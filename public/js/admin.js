async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { "Content-Type":"application/json", ...(options.headers || {}) } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "حدث خطأ.");
  return data;
}
function safe(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
}
async function loadAdmin() {
  try {
    const me = await api("/api/me");
    if (!me.user || me.user.role !== "admin") { location.href = "/login.html"; return; }
    document.querySelector("#adminName").textContent = me.user.name;
    const stats = await api("/api/admin/stats");
    document.querySelector("#userCount").textContent = stats.users;
    document.querySelector("#adminCount").textContent = stats.admins;
    document.querySelector("#messageCount").textContent = stats.messages;
    const users = await api("/api/admin/users");
    document.querySelector("#usersTable").innerHTML = users.users.map(u => `<tr>
      <td>${safe(u.name)}</td><td>${safe(u.email)}</td><td><span class="role-pill">${u.role === "admin" ? "مدير" : "مستخدم"}</span></td>
      <td>${safe(u.created_at)}</td><td><button class="table-action" data-id="${u.id}" data-role="${u.role === "admin" ? "user" : "admin"}">${u.role === "admin" ? "إزالة الإدارة" : "ترقية لمدير"}</button></td>
    </tr>`).join("") || '<tr><td colspan="5">لا يوجد مستخدمون.</td></tr>';
    document.querySelectorAll(".table-action").forEach(btn => btn.addEventListener("click", async () => {
      try {
        await api(`/api/admin/users/${btn.dataset.id}/role`, { method:"PATCH", body:JSON.stringify({ role:btn.dataset.role }) });
        loadAdmin();
      } catch(e) { document.querySelector("#adminStatus").textContent = e.message; }
    }));
    const messages = await api("/api/admin/messages");
    document.querySelector("#messagesList").innerHTML = messages.messages.map(m => `<article class="message-card"><div><b>${safe(m.name)}</b><span>${safe(m.email)} · ${safe(m.created_at)}</span></div><p>${safe(m.message)}</p></article>`).join("") || "<p>لا توجد رسائل حتى الآن.</p>";
  } catch (e) {
    document.querySelector("#adminStatus").textContent = e.message;
    if (e.message.includes("مدير") || e.message.includes("تسجيل")) location.href = "/login.html";
  }
}
document.querySelector("#logoutBtn").addEventListener("click", async () => { await fetch("/api/logout", {method:"POST"}); location.href="/"; });
loadAdmin();
