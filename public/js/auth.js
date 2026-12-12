
const loginForm = document.querySelector("#loginForm");
const registerForm = document.querySelector("#registerForm");
const form = loginForm || registerForm;

if (form) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();

    const status = document.querySelector("#authStatus");
    const payload = Object.fromEntries(new FormData(form));
    const endpoint = loginForm ? "/api/login" : "/api/register";
    const button = form.querySelector("button");

    button.disabled = true;
    button.textContent = "جارٍ التحقق...";

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "حدث خطأ.");
      }

      if (!data.user) {
        throw new Error("تمت العملية لكن لم يتم استلام بيانات المستخدم.");
      }

      // التأكد من أن الجلسة محفوظة بالفعل
      const check = await fetch("/api/me", {
        credentials: "same-origin"
      });

      const sessionData = await check.json();

      if (!check.ok || !sessionData.user) {
        throw new Error("تم إنشاء الحساب، لكن جلسة الدخول لم تُحفظ.");
      }

      if (status) {
        status.textContent = "تم بنجاح، جارٍ تحويلك...";
        status.className = "form-status success";
      }

      location.href = sessionData.user.role === "admin"
        ? "/admin.html"
        : "/";

    } catch (err) {
      if (status) {
        status.textContent = err.message;
        status.className = "form-status error";
      }
    } finally {
      button.disabled = false;
      button.textContent = loginForm
        ? "دخول إلى الحساب ←"
        : "إنشاء الحساب ←";
    }
  });
}
