
const menuToggle = document.querySelector("#menuToggle");
const nav = document.querySelector("#mainNav");

if (menuToggle && nav) {
  menuToggle.addEventListener("click", () => {
    nav.classList.toggle("open");
  });
}

async function refreshNav() {
  const area = document.querySelector("#navActions");
  if (!area) return;

  try {
    const response = await fetch("/api/me", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store"
    });

    if (!response.ok) {
      throw new Error("تعذر التحقق من تسجيل الدخول");
    }

    const data = await response.json();

    if (data.user) {
      area.innerHTML = `
        <span class="nav-user">
          أهلاً، ${escapeHtml(data.user.name)}
        </span>

        ${data.user.role === "admin"
          ? '<a class="btn btn-primary" href="/admin.html">لوحة الإدارة</a>'
          : ""}

        <button class="btn btn-ghost" id="logoutNav">
          خروج
        </button>
      `;

      const logoutButton = document.querySelector("#logoutNav");

      logoutButton.addEventListener("click", async () => {
        try {
          const result = await fetch("/api/logout", {
            method: "POST",
            credentials: "same-origin"
          });

          if (result.ok) {
            location.reload();
          }
        } catch {
          alert("تعذر تسجيل الخروج.");
        }
      });
    }

  } catch (error) {
    console.error("Navigation session error:", error);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

refreshNav();

// نموذج التواصل
const contactForm = document.querySelector("#contactForm");

if (contactForm) {
  contactForm.addEventListener("submit", async e => {
    e.preventDefault();

    const status = document.querySelector("#contactStatus");
    const data = Object.fromEntries(new FormData(contactForm));

    try {
      const r = await fetch("/api/contact", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(data)
      });

      const result = await r.json();

      status.textContent = result.message || result.error;
      status.className = "form-status " + (r.ok ? "success" : "error");

      if (r.ok) contactForm.reset();

    } catch {
      status.textContent = "تعذر الاتصال بالخادم.";
      status.className = "form-status error";
    }
  });
}
