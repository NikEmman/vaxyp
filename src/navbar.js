// Shared navigation for every page: a rail on the left, or a bar with a menu
// on narrow screens. Load it as a plain <script> right after
// themeInit.js, with data-page naming the current section:
//   <script src="../src/navbar.js" data-page="sketcher"></script>
// It writes the header in place, so the page's own scripts find it as if it
// were in the markup, and marks the current section.
(function () {
  const script = document.currentScript;
  const page = script.dataset.page || "home";
  // relative path back to the app root, taken from how the script was linked
  const root = script.getAttribute("src").replace(/src\/navbar\.js$/, "");

  const icon = (body, size = 22) =>
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`;
  const ICONS = {
    home: '<path d="M4 5a2 2 0 0 1 2-2h3.5l2 2.5H18a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"></path><path d="M8 12h8M8 16h5"></path>',
    tools:
      '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><path d="M14 2v6h6"></path><path d="M8 13h8M8 17h5"></path>',
    sketcher:
      '<path d="M7 3 4 21M17 3l3 18"></path><path d="M12 4v3M12 10.5v3M12 17v3"></path>',
    settings:
      '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"></path><circle cx="16" cy="7" r="2.6"></circle><circle cx="8" cy="17" r="2.6"></circle>',
    law: '<path d="M12 4v16M7 20h10M5 7h14"></path><path d="M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z"></path>',
    help: '<circle cx="12" cy="12" r="9"></circle><path d="M9.3 9.2a2.8 2.8 0 0 1 5.4.9c0 1.9-2.7 2.6-2.7 2.6"></path><path d="M12 16.5h.01"></path>',
  };

  const current = (key) => (key === page ? ' aria-current="page"' : "");
  const link = (key, href, label, attrs = "") =>
    `<a class="navLink" data-nav="${key}" href="${root + href || "./"}"${current(key)}${attrs}>${icon(ICONS[key])}<span>${label}</span></a>`;

  // the tour, F.A.Q. and patch notes belong to the main app
  const helpMenu =
    page === "home"
      ? `<div class="helpMenu" id="help-menu">
          <button class="navLink helpToggle" id="help-menu-toggle" aria-expanded="false" aria-controls="help-menu-list">
            ${icon(ICONS.help)}<span>Βοήθεια</span>
          </button>
          <div class="helpMenuList" id="help-menu-list">
            <button id="tour-help">Οδηγίες χρήσης</button>
            <button id="genikes-help">Συχνές ερωτήσεις</button>
            <button id="patch-help">Τι νέο υπάρχει;</button>
          </div>
        </div>`
      : "";

  const header = document.createElement("header");
  header.className = "appNav";
  header.innerHTML = `
    <a class="brand" href="${root || "./"}" title="Βοηθ. ΑΞ.ΥΠ, αρχική σελίδα">
      <img src="${root}images/logo.png" alt="Βοηθ. ΑΞ.ΥΠ" width="40" height="40" />
    </a>
    <nav class="navButtons" id="navButtons" aria-label="Κύριο μενού">
      ${link("home", "", "Υπόθεση")}
      ${link("tools", "tools/", "PDF", ' title="Εργαλεία PDF"')}
      ${link("sketcher", "sketcher/", "Σκαρίφημα")}
      <a class="navLink" href="https://astynomoi.github.io/astynomika/" target="_blank" rel="noopener noreferrer" title="Ευρετήριο νομοθεσίας από την ομάδα ΑστυΝομικά (ανοίγει σε νέα καρτέλα)">${icon(ICONS.law)}<span>Νομοθεσία</span></a>
      ${link("settings", "form/", "Ρυθμίσεις", ' id="settings-link" title="Στοιχεία υπηρεσίας και ανακριτικών"')}
    </nav>
    <div class="headerEnd">
      ${helpMenu}
      <button class="theme-toggle" id="theme-toggle" title="Αλλαγή θέματος"></button>
      <button class="nav-toggle" id="nav-toggle" aria-expanded="false" aria-controls="navButtons" aria-label="Μενού">
        <span></span><span></span><span></span>
      </button>
    </div>`;
  script.after(header);

  // Mobile menu. The main app's tour opens and closes it through
  // openNavMenu/closeNavMenu in stateManager.js, which use the same classes.
  const toggleBtn = header.querySelector("#nav-toggle");
  const navButtons = header.querySelector("#navButtons");
  const setOpen = (open) => {
    toggleBtn.classList.toggle("open", open);
    navButtons.classList.toggle("open", open);
    toggleBtn.setAttribute("aria-expanded", String(open));
  };

  toggleBtn.addEventListener("click", () =>
    setOpen(!navButtons.classList.contains("open"))
  );
  navButtons.addEventListener("click", (e) => {
    if (e.target.closest("a")) setOpen(false);
  });
  document.addEventListener("click", (e) => {
    if (!navButtons.classList.contains("open")) return;
    // Tour popover buttons live outside the menu, so their clicks would
    // otherwise close it mid-tour; the tour opens and closes it itself.
    if (document.body.classList.contains("driver-active")) return;
    if (toggleBtn.contains(e.target) || navButtons.contains(e.target)) return;
    setOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") setOpen(false);
  });
})();
