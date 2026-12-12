const loginForm = document.querySelector("#loginForm");
const registerForm = document.querySelector("#registerForm");
const form = loginForm || registerForm;
if (form) form.addEventListener("submit", async e => {
  e.preventDefault();
  const status = document.querySelector("#authStatus");
  const payload = Object.fromEntries(new FormData(form));
  const endpoint = loginForm ? "/api/login" : "/api/register";
  const button = form.querySelector("button");
  button.disabled = true; button.textContent = "جارٍ التحقق...";
  try {
    const response = await fetch(endpoint, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "حدث خطأ.");
    status.textContent = "تم بنجاح، جارٍ تحويلك...";
    status.className = "form-status success";
    location.href = data.user.role === "admin" ? "/admin.html" : "/";
  } catch (err) {
    status.textContent = err.message;
    status.className = "form-status error";
  } finally { button.disabled = false; button.textContent = loginForm ? "دخول إلى الحساب ←" : "إنشاء الحساب ←"; }
});
