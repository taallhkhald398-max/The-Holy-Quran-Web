(() => {
    "use strict";

    const installButton = document.getElementById("install-app");
    if (!installButton) {
        return;
    }

    const isStandalone = window.matchMedia("(display-mode: standalone)").matches
        || window.navigator.standalone === true;

    if (isStandalone) {
        installButton.hidden = true;
    }

    let installPrompt = null;

    window.addEventListener("beforeinstallprompt", (event) => {
        event.preventDefault();
        installPrompt = event;
    });

    installButton.addEventListener("click", async () => {
        if (!installPrompt) {
            const isAppleMobile = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
            const instructions = isAppleMobile
                ? "لتثبيت التطبيق، اضغط على زر المشاركة ثم اختر «إضافة إلى الشاشة الرئيسية»."
                : "لتثبيت التطبيق، افتح قائمة المتصفح واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».";
            window.alert(instructions);
            return;
        }

        const prompt = installPrompt;
        installPrompt = null;
        await prompt.prompt();
        await prompt.userChoice;
    });

    window.addEventListener("appinstalled", () => {
        installPrompt = null;
        installButton.hidden = true;
    });

    if ("serviceWorker" in navigator) {
        window.addEventListener("load", () => {
            navigator.serviceWorker.register("./service-worker.js")
                .catch((error) => {
                    console.error("تعذر تجهيز وِرد للاستخدام دون اتصال.", error);
                });
        });
    }
})();
