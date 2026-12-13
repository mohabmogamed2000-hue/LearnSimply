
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




// Forced smooth scrolling animation
document.addEventListener("click", function (e) {
  const link = e.target.closest('a[href^="#"]');

  if (!link) return;

  const targetId = link.getAttribute("href");

  if (!targetId || targetId === "#") return;

  const target = document.querySelector(targetId);

  if (!target) return;

  e.preventDefault();

  const startPosition = window.scrollY;
  const targetPosition =
    target.getBoundingClientRect().top + window.scrollY;

  const distance = targetPosition - startPosition;
  const duration = 900;
  let startTime = null;

  function animateScroll(currentTime) {
    if (!startTime) startTime = currentTime;

    const elapsed = currentTime - startTime;
    const progress = Math.min(elapsed / duration, 1);

    // Smooth ease-in-out movement
    const easing = progress < 0.5
      ? 4 * progress * progress * progress
      : 1 - Math.pow(-2 * progress + 2, 3) / 2;

    window.scrollTo(0, startPosition + distance * easing);

    if (progress < 1) {
      requestAnimationFrame(animateScroll);
    }
  }

  requestAnimationFrame(animateScroll);

  if (nav && nav.classList.contains("open")) {
    nav.classList.remove("open");
  }

  history.replaceState(null, "", targetId);
}, true);
