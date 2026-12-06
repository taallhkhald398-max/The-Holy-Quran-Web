(() => {
    "use strict";

    const byId = (id) => document.getElementById(id);
    const authForm = byId("auth-form");
    const recoveryForm = byId("recovery-form");
    const profilePanel = byId("profile-panel");
    const setupNotice = byId("setup-notice");
    const accountMessage = byId("account-message");
    const authSubmit = byId("submit-auth");
    const recoverySubmit = byId("recovery-submit");
    const formatter = new Intl.NumberFormat("ar-EG");
    const storageKeys = {
        bookmarks: "wird-quran-bookmarks",
        lastRead: "wird-quran-last-read",
        syncUser: "wird-quran-sync-user"
    };

    let client = null;
    let progressSync = null;
    let mode = "login";
    let recoveringPassword =
        new URLSearchParams(window.location.search).get("mode") === "recovery";

    function announce(message, isError = false, target = accountMessage) {
        target.textContent = message;
        target.classList.toggle("is-error", isError);
        target.hidden = false;
    }

    function clearMessage(target = accountMessage) {
        target.textContent = "";
        target.classList.remove("is-error");
        target.hidden = true;
    }

    function setFormDisabled(disabled) {
        authForm.querySelectorAll("input, button").forEach((control) => {
            control.disabled = disabled;
        });
    }

    function localValue(key, fallback) {
        try {
            return localStorage.getItem(key) ?? fallback;
        } catch (error) {
            console.error("تعذرت قراءة بيانات الحساب المحفوظة على هذا الجهاز.", error);
            return fallback;
        }
    }

    function localJson(key, fallback) {
        try {
            return JSON.parse(localValue(key, JSON.stringify(fallback)));
        } catch (error) {
            console.error("بيانات القراءة المحفوظة غير صالحة.", error);
            return fallback;
        }
    }

    function renderLocalProgress() {
        const bookmarks = localJson(storageKeys.bookmarks, []);
        byId("profile-bookmarks").textContent =
            formatter.format(Array.isArray(bookmarks) ? bookmarks.length : 0);

        const lastRead = localJson(storageKeys.lastRead, null);
        byId("profile-last-read").textContent =
            lastRead && typeof lastRead.surahName === "string" &&
            Number.isInteger(lastRead.ayahNumber)
                ? `سورة ${lastRead.surahName.replace(/^سُورَةُ\s*/u, "")}، آية ${formatter.format(lastRead.ayahNumber)}`
                : "لم تبدأ القراءة بعد";
    }

    function setMode(nextMode) {
        mode = nextMode;
        const signup = mode === "signup";
        byId("name-field").hidden = !signup;
        byId("display-name").required = signup;
        byId("form-title").textContent = signup ? "إنشاء حساب" : "تسجيل الدخول";
        byId("form-description").textContent = signup
            ? "أنشئ حسابك بالبريد الإلكتروني وكلمة مرور قوية."
            : "أدخل بريدك الإلكتروني وكلمة المرور للمتابعة.";
        authSubmit.textContent = signup ? "إنشاء الحساب" : "دخول";
        byId("switch-prompt").textContent = signup ? "لديك حساب بالفعل؟" : "ليس لديك حساب؟";
        byId("switch-mode").textContent = signup ? "تسجيل الدخول" : "إنشاء حساب جديد";
        byId("password").autocomplete = signup ? "new-password" : "current-password";
        byId("forgot-password").hidden = signup;
        clearMessage();
    }

    function updateProfile(user) {
        const email = user.email || "";
        const name = user.user_metadata?.display_name || email.split("@")[0] || "قارئ القرآن";
        byId("profile-name").textContent = `أهلًا، ${name}`;
        byId("profile-email").textContent = email;
        byId("profile-display-name").value = name;
        byId("profile-avatar").textContent = Array.from(name.trim())[0] || "و";
        try {
            byId("progress-sync-opt-in").checked =
                localStorage.getItem(storageKeys.syncUser) === user.id;
        } catch (error) {
            console.error("تعذر قراءة إعداد مزامنة القراءة.", error);
            byId("progress-sync-opt-in").checked = false;
        }
        renderLocalProgress();
    }

    function showSignIn() {
        recoveringPassword = false;
        const url = new URL(window.location.href);
        url.searchParams.delete("mode");
        window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
        recoveryForm.hidden = true;
        profilePanel.hidden = true;
        authForm.hidden = false;
        setMode("login");
    }

    function showRecoveryForm(reset = false) {
        recoveringPassword = reset;
        authForm.hidden = true;
        profilePanel.hidden = true;
        recoveryForm.hidden = false;
        byId("recovery-title").textContent =
            reset ? "تعيين كلمة مرور جديدة" : "استعادة كلمة المرور";
        byId("recovery-description").textContent = reset
            ? "اكتب كلمة مرور جديدة لا تقل عن ٨ أحرف، ثم أكّدها."
            : "أدخل بريدك الإلكتروني لنرسل لك رابطًا آمنًا لتعيين كلمة مرور جديدة.";
        byId("recovery-email-label").hidden = reset;
        byId("recovery-email").hidden = reset;
        byId("recovery-email").required = !reset;
        byId("new-password-field").hidden = !reset;
        byId("confirm-password-field").hidden = !reset;
        byId("new-password").required = reset;
        byId("confirm-password").required = reset;
        recoverySubmit.textContent = reset ? "حفظ كلمة المرور الجديدة" : "إرسال رابط الاستعادة";
        clearMessage();
    }

    function renderUser(user) {
        if (recoveringPassword) {
            showRecoveryForm(true);
            return;
        }
        const signedIn = Boolean(user);
        authForm.hidden = signedIn;
        recoveryForm.hidden = true;
        profilePanel.hidden = !signedIn;
        clearMessage();
        if (user) updateProfile(user);
    }

    function authErrorMessage(error) {
        const message = error?.message || "";
        if (/invalid login credentials/i.test(message)) {
            return "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
        }
        if (/user already registered/i.test(message)) {
            return "هذا البريد مسجّل بالفعل. جرّب تسجيل الدخول.";
        }
        if (/password.*(at least|weak)/i.test(message)) {
            return "كلمة المرور لا تحقق الحد الأدنى الذي تتطلبه الخدمة.";
        }
        if (/email not confirmed/i.test(message)) {
            return "أكّد بريدك الإلكتروني من رسالة التأكيد، ثم سجّل الدخول.";
        }
        if (/redirect.*not allowed|url.*not allowed/i.test(message)) {
            return "عنوان الموقع غير مضاف إلى عناوين العودة المسموح بها في Supabase.";
        }
        if (/provider.*disabled|unsupported provider/i.test(message)) {
            return "طريقة تسجيل الدخول هذه غير مفعّلة في إعدادات Supabase.";
        }
        return message || "تعذر إكمال الطلب. حاول مرة أخرى.";
    }

    function redirectUrl(recovery = false) {
        if (!["http:", "https:"].includes(window.location.protocol)) {
            throw new Error("افتح الموقع عبر Live Server أو HTTPS، وليس من ملف مباشر.");
        }
        const url = new URL(window.location.href);
        url.hash = "";
        if (recovery) url.searchParams.set("mode", "recovery");
        else url.searchParams.delete("mode");
        return url.toString();
    }

    async function checkOAuthProviders(config) {
        const status = byId("oauth-status");
        try {
            const response = await fetch(`${config.url}/auth/v1/settings`, {
                headers: { apikey: config.publishableKey }
            });
            if (!response.ok) {
                throw new Error(`تعذر التحقق من المزوّدين (${response.status}).`);
            }
            const settings = await response.json();
            const googleButton = document.querySelector('[data-provider="google"]');
            const googleEnabled = settings.external?.google === true;
            googleButton.disabled = !googleEnabled;
            googleButton.title = googleEnabled
                ? ""
                : "فعّل Google في مزوّدي المصادقة لمشروع Supabase المرتبط بالموقع.";
            if (!googleEnabled) {
                status.replaceChildren();
                const message = document.createElement("span");
                message.textContent =
                    "مشروع Supabase المرتبط بالموقع ما زال يبلغ أن Google غير مفعّل. تأكد من حفظ الإعدادات في المشروع المطابق للرابط الظاهر في ملف الإعداد. ";
                const link = document.createElement("a");
                link.href = "https://supabase.com/dashboard/project/onmrdxpzhlioyyuzmqwr/auth/providers";
                link.target = "_blank";
                link.rel = "noreferrer";
                link.textContent = "فتح إعدادات مزوّدي الدخول";
                status.append(message, link);
                status.hidden = false;
            } else {
                status.replaceChildren();
                status.hidden = true;
            }
        } catch (error) {
            console.error("تعذر التحقق من إعدادات تسجيل الدخول الاجتماعي.", error);
            status.textContent =
                "تعذر التحقق من إعداد Google. أعد تحميل الصفحة بعد التأكد من اتصال Supabase.";
            status.hidden = false;
            const googleButton = document.querySelector('[data-provider="google"]');
            googleButton.disabled = true;
            googleButton.title = "تعذر التحقق من حالة Google في Supabase.";
        }
    }

    function initializeSupabase() {
        const config = window.WIRD_SUPABASE_CONFIG;
        if (!config || typeof config.url !== "string" ||
            typeof config.publishableKey !== "string" ||
            !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(config.url.trim()) ||
            config.publishableKey.trim().length < 20) {
            announce("إعدادات Supabase ناقصة أو غير صحيحة.", true, setupNotice);
            setFormDisabled(true);
            return;
        }

        if (!window.supabase || typeof window.supabase.createClient !== "function") {
            announce(
                "لم تُحمّل مكتبة Supabase. تحقق من اتصال الإنترنت ثم أعد تحميل الصفحة.",
                true,
                setupNotice
            );
            setFormDisabled(true);
            return;
        }

        try {
            client = window.supabase.createClient(
                config.url.trim(),
                config.publishableKey.trim(),
                { auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true } }
            );
        } catch (error) {
            console.error("تعذر إنشاء عميل Supabase.", error);
            announce(`تعذر تهيئة Supabase: ${error.message}`, true, setupNotice);
            setFormDisabled(true);
            return;
        }

        setupNotice.hidden = true;
        setFormDisabled(false);
        if (window.WirdProgressSync?.create) {
            progressSync = window.WirdProgressSync.create(client, (error) => {
                announce(`تعذرت مزامنة القراءة: ${authErrorMessage(error)}`, true);
            });
        }
        void checkOAuthProviders({
            url: config.url.trim(),
            publishableKey: config.publishableKey.trim()
        });

        client.auth.onAuthStateChange((event, session) => {
            if (event === "PASSWORD_RECOVERY") {
                showRecoveryForm(true);
            } else if (!recoveringPassword) {
                renderUser(session?.user || null);
            }
        });
        client.auth.getSession().then(({ data, error }) => {
            if (error) throw error;
            if (recoveringPassword) showRecoveryForm(true);
            else renderUser(data.session?.user || null);
        }).catch((error) => {
            console.error("تعذر تحميل جلسة الحساب.", error);
            announce(authErrorMessage(error), true);
        });
    }

    authForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        clearMessage();
        if (!client) {
            announce("تعذر الاتصال بخدمة الحسابات. أعد تحميل الصفحة أو تحقق من إعداد Supabase.", true);
            return;
        }

        const email = byId("email").value.trim();
        const password = byId("password").value;
        const displayName = byId("display-name").value.trim();
        authSubmit.disabled = true;
        authSubmit.textContent = mode === "signup" ? "جارٍ إنشاء الحساب…" : "جارٍ تسجيل الدخول…";

        try {
            if (mode === "signup") {
                const { data, error } = await client.auth.signUp({
                    email,
                    password,
                    options: {
                        data: { display_name: displayName },
                        emailRedirectTo: redirectUrl()
                    }
                });
                if (error) throw error;
                if (data.session && data.user) {
                    renderUser(data.user);
                    announce("تم إنشاء حسابك وتسجيل الدخول بنجاح.");
                } else {
                    setMode("login");
                    byId("email").value = email;
                    byId("resend-confirmation").hidden = false;
                    announce("تم إنشاء الحساب. افحص بريدك لإكمال التأكيد قبل تسجيل الدخول.");
                }
            } else {
                const { data, error } = await client.auth.signInWithPassword({ email, password });
                if (error) throw error;
                renderUser(data.user);
                announce("تم تسجيل الدخول بنجاح.");
            }
        } catch (error) {
            console.error("تعذر إكمال تسجيل الدخول أو إنشاء الحساب.", error);
            announce(authErrorMessage(error), true);
        } finally {
            authSubmit.disabled = false;
            authSubmit.textContent = mode === "signup" ? "إنشاء الحساب" : "دخول";
        }
    });

    byId("switch-mode").addEventListener("click", () => {
        setMode(mode === "login" ? "signup" : "login");
    });

    byId("forgot-password").addEventListener("click", () => {
        recoveryForm.hidden = false;
        authForm.hidden = true;
        profilePanel.hidden = true;
        recoveringPassword = false;
        byId("recovery-title").textContent = "استعادة كلمة المرور";
        byId("recovery-description").textContent =
            "أدخل بريدك الإلكتروني لنرسل لك رابطًا آمنًا لتعيين كلمة مرور جديدة.";
        byId("recovery-email-label").hidden = false;
        byId("recovery-email").hidden = false;
        byId("recovery-email").required = true;
        byId("new-password-field").hidden = true;
        byId("confirm-password-field").hidden = true;
        byId("new-password").required = false;
        byId("confirm-password").required = false;
        recoverySubmit.textContent = "إرسال رابط الاستعادة";
        clearMessage();
    });

    byId("cancel-recovery").addEventListener("click", showSignIn);

    recoveryForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        clearMessage();
        if (!client) {
            announce("خدمة الحسابات غير متصلة.", true);
            return;
        }
        recoverySubmit.disabled = true;
        try {
            if (recoveringPassword) {
                const password = byId("new-password").value;
                if (password !== byId("confirm-password").value) {
                    throw new Error("كلمتا المرور غير متطابقتين.");
                }
                if (password.length < 8) throw new Error("يجب ألا تقل كلمة المرور عن ٨ أحرف.");
                const { error } = await client.auth.updateUser({ password });
                if (error) throw error;
                showSignIn();
                announce("تم تغيير كلمة المرور. يمكنك تسجيل الدخول الآن.");
            } else {
                const email = byId("recovery-email").value.trim();
                const { error } = await client.auth.resetPasswordForEmail(email, {
                    redirectTo: redirectUrl(true)
                });
                if (error) throw error;
                announce("إذا كان البريد مسجّلًا، فستصلك رسالة لإعادة تعيين كلمة المرور.");
            }
        } catch (error) {
            console.error("تعذر استعادة كلمة المرور.", error);
            announce(authErrorMessage(error), true);
        } finally {
            recoverySubmit.disabled = false;
            recoverySubmit.textContent = recoveringPassword
                ? "حفظ كلمة المرور الجديدة"
                : "إرسال رابط الاستعادة";
        }
    });

    document.querySelectorAll("[data-provider]").forEach((button) => {
        button.addEventListener("click", async () => {
            clearMessage();
            if (!client) {
                announce("تعذر الاتصال بخدمة الحسابات. أعد تحميل الصفحة.", true);
                return;
            }
            button.disabled = true;
            try {
                const { error } = await client.auth.signInWithOAuth({
                    provider: button.dataset.provider,
                    options: { redirectTo: redirectUrl() }
                });
                if (error) throw error;
            } catch (error) {
                console.error("تعذر بدء تسجيل الدخول الاجتماعي.", error);
                announce(authErrorMessage(error), true);
                button.disabled = false;
            }
        });
    });

    byId("resend-confirmation").addEventListener("click", async (event) => {
        clearMessage();
        if (!client) {
            announce("خدمة الحسابات غير متصلة.", true);
            return;
        }
        const email = byId("email").value.trim();
        if (!email) {
            announce("اكتب بريدك الإلكتروني أولًا.", true);
            return;
        }
        const button = event.currentTarget;
        button.disabled = true;
        try {
            const { error } = await client.auth.resend({
                type: "signup",
                email,
                options: { emailRedirectTo: redirectUrl() }
            });
            if (error) throw error;
            announce("أُعيد إرسال رسالة التأكيد.");
        } catch (error) {
            console.error("تعذر إعادة إرسال رسالة التأكيد.", error);
            announce(authErrorMessage(error), true);
        } finally {
            button.disabled = false;
        }
    });

    byId("profile-form").addEventListener("submit", async (event) => {
        event.preventDefault();
        clearMessage();
        const name = byId("profile-display-name").value.trim();
        if (!name) {
            announce("اكتب اسمًا قبل الحفظ.", true);
            return;
        }
        const button = event.submitter;
        if (button) {
            button.disabled = true;
            button.textContent = "جارٍ الحفظ…";
        }
        try {
            const { data, error } = await client.auth.updateUser({
                data: { display_name: name }
            });
            if (error) throw error;
            updateProfile(data.user);
            announce("تم حفظ بيانات ملفك الشخصي.");
        } catch (error) {
            console.error("تعذر تحديث الملف الشخصي.", error);
            announce(authErrorMessage(error), true);
        } finally {
            if (button) {
                button.disabled = false;
                button.textContent = "حفظ الملف الشخصي";
            }
        }
    });

    byId("sign-out").addEventListener("click", async () => {
        clearMessage();
        try {
            const { error } = await client.auth.signOut();
            if (error) throw error;
            renderUser(null);
            announce("تم تسجيل الخروج.");
        } catch (error) {
            console.error("تعذر تسجيل الخروج.", error);
            announce(authErrorMessage(error), true);
        }
    });

    byId("progress-sync-opt-in").addEventListener("change", async (event) => {
        clearMessage();
        const checkbox = event.currentTarget;
        try {
            const { data, error } = await client.auth.getUser();
            if (error) throw error;
            if (!data.user) throw new Error("لا توجد جلسة حساب نشطة.");
            if (checkbox.checked) {
                localStorage.setItem(storageKeys.syncUser, data.user.id);
                if (!progressSync || !(await progressSync.syncUser(data.user))) {
                    throw new Error("تعذرت مزامنة البيانات مع الحساب.");
                }
                announce("تم تفعيل مزامنة محفوظاتك مع هذا الحساب.");
            } else {
                if (localStorage.getItem(storageKeys.syncUser) === data.user.id) {
                    localStorage.removeItem(storageKeys.syncUser);
                }
                announce("تم إيقاف المزامنة. بيانات الحساب الحالية لم تُحذف.");
            }
        } catch (error) {
            console.error("تعذر تغيير إعداد مزامنة القراءة.", error);
            try {
                localStorage.removeItem(storageKeys.syncUser);
            } catch (storageError) {
                console.error("تعذر إعادة إعداد المزامنة إلى حالته السابقة.", storageError);
            }
            checkbox.checked = false;
            announce(authErrorMessage(error), true);
        }
    });

    window.addEventListener("wird:progress-synced", renderLocalProgress);
    setMode("login");
    if (recoveringPassword) showRecoveryForm(true);
    initializeSupabase();
})();
