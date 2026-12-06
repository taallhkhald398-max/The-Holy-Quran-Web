(() => {
    "use strict";

    const tableName = "wird_reader_progress";
    const localKeys = {
        bookmarks: "wird-quran-bookmarks",
        lastRead: "wird-quran-last-read",
        lastReadChanged: "wird-quran-last-read-changed",
        optedInUser: "wird-quran-sync-user"
    };

    function readJson(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            return raw === null ? fallback : JSON.parse(raw);
        } catch (error) {
            console.error(`تعذرت قراءة بيانات ${key}.`, error);
            return fallback;
        }
    }

    function readLocalProgress() {
        const bookmarks = readJson(localKeys.bookmarks, []);
        const lastRead = readJson(localKeys.lastRead, null);
        const changed = Date.parse(localStorage.getItem(localKeys.lastReadChanged) || "");
        return {
            bookmarks: Array.isArray(bookmarks) ? bookmarks : [],
            lastRead: isValidLastRead(lastRead) ? lastRead : null,
            lastReadChangedAt: Number.isFinite(changed) ? changed : 0
        };
    }

    function isValidBookmark(item) {
        return item && Number.isInteger(item.surahNumber) &&
            item.surahNumber >= 1 && item.surahNumber <= 114 &&
            Number.isInteger(item.ayahNumber) && item.ayahNumber >= 1 &&
            typeof item.text === "string";
    }

    function isValidLastRead(value) {
        return value && Number.isInteger(value.surahNumber) &&
            value.surahNumber >= 1 && value.surahNumber <= 114 &&
            Number.isInteger(value.ayahNumber) && value.ayahNumber >= 1 &&
            typeof value.surahName === "string";
    }

    function mergeBookmarks(...lists) {
        const byVerse = new Map();
        for (const list of lists) {
            if (!Array.isArray(list)) continue;
            for (const item of list) {
                if (!isValidBookmark(item)) continue;
                byVerse.set(`${item.surahNumber}:${item.ayahNumber}`, item);
            }
        }
        return [...byVerse.values()];
    }

    function safeWriteLocal(progress) {
        try {
            localStorage.setItem(localKeys.bookmarks, JSON.stringify(progress.bookmarks));
            if (progress.lastRead) {
                localStorage.setItem(localKeys.lastRead, JSON.stringify(progress.lastRead));
            } else {
                localStorage.removeItem(localKeys.lastRead);
            }
            localStorage.setItem(
                localKeys.lastReadChanged,
                String(progress.lastReadChangedAt || Date.now())
            );
        } catch (error) {
            console.error("تعذر حفظ مزامنة القراءة على هذا الجهاز.", error);
            throw new Error("تعذر حفظ بيانات القراءة على هذا الجهاز.");
        }
    }

    function create(client, onError = () => {}) {
        let activeUserId = null;
        let debounceTimer = null;
        let syncQueue = Promise.resolve();
        let applyingRemote = false;

        function isEnabledFor(userId) {
            try {
                return localStorage.getItem(localKeys.optedInUser) === userId;
            } catch (error) {
                console.error("تعذر قراءة إعداد مزامنة القراءة.", error);
                return false;
            }
        }

        async function readRemote(userId) {
            const { data, error } = await client
                .from(tableName)
                .select("bookmarks,last_read,updated_at")
                .eq("user_id", userId)
                .maybeSingle();
            if (error) throw error;
            return data;
        }

        async function writeRemote(userId, progress) {
            const { error } = await client.from(tableName).upsert({
                user_id: userId,
                bookmarks: progress.bookmarks,
                last_read: progress.lastRead,
                updated_at: new Date().toISOString()
            }, { onConflict: "user_id" });
            if (error) throw error;
        }

        function serialize(task) {
            syncQueue = syncQueue.then(task, task);
            return syncQueue;
        }

        function schedulePush() {
            if (!activeUserId || !isEnabledFor(activeUserId) || applyingRemote) return;
            window.clearTimeout(debounceTimer);
            const userId = activeUserId;
            debounceTimer = window.setTimeout(() => {
                serialize(async () => {
                    if (activeUserId !== userId || !isEnabledFor(userId)) return;
                    await writeRemote(userId, readLocalProgress());
                }).catch((error) => {
                    console.error("تعذرت مزامنة تقدم القراءة مع الحساب.", error);
                    onError(error);
                });
            }, 600);
        }

        async function syncUser(user) {
            activeUserId = user?.id || null;
            window.clearTimeout(debounceTimer);
            if (!activeUserId || !isEnabledFor(activeUserId)) return false;
            const userId = activeUserId;

            try {
                await serialize(async () => {
                    if (activeUserId !== userId) return;
                    const [remote, local] = await Promise.all([
                        readRemote(userId),
                        Promise.resolve(readLocalProgress())
                    ]);
                    if (activeUserId !== userId) return;

                    if (!remote) {
                        await writeRemote(userId, local);
                        return;
                    }

                    const remoteTime = Date.parse(remote.updated_at || "");
                    const remoteLastRead = isValidLastRead(remote.last_read)
                        ? remote.last_read
                        : null;
                    const localIsNewer = local.lastReadChangedAt > 0 &&
                        Number.isFinite(remoteTime) &&
                        local.lastReadChangedAt > remoteTime;
                    const merged = {
                        bookmarks: mergeBookmarks(remote.bookmarks, local.bookmarks),
                        lastRead: localIsNewer ? local.lastRead : (remoteLastRead || local.lastRead),
                        lastReadChangedAt: localIsNewer
                            ? local.lastReadChangedAt
                            : (Number.isFinite(remoteTime) ? remoteTime : local.lastReadChangedAt)
                    };
                    applyingRemote = true;
                    safeWriteLocal(merged);
                    applyingRemote = false;
                    await writeRemote(userId, merged);
                    window.dispatchEvent(new CustomEvent("wird:progress-synced"));
                });
                return true;
            } catch (error) {
                applyingRemote = false;
                console.error("تعذرت مزامنة تقدم القراءة.", error);
                onError(error);
                return false;
            }
        }

        function onLocalChange() {
            schedulePush();
        }

        window.addEventListener("wird:progress-changed", onLocalChange);
        client.auth.onAuthStateChange((_event, session) => {
            void syncUser(session?.user || null);
        });

        return {
            syncUser,
            dispose() {
                activeUserId = null;
                window.clearTimeout(debounceTimer);
                window.removeEventListener("wird:progress-changed", onLocalChange);
            }
        };
    }

    window.WirdProgressSync = { create };
})();
