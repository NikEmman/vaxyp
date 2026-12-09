// Shared header for every page. Load it as a plain <script> right after
// themeInit.js, with data-page naming the current section:
//   <script src="../src/navbar.js" data-page="sketcher"></script>
// It writes the header in place, so the page's own scripts find it as if it
// were in the markup, and marks the current section.
(function () {
  const script = document.currentScript;
  const page = script.dataset.page || "home";
  // relative path back to the app root, taken from how the script was linked
  const root = script.getAttribute("src").replace(/src\/navbar\.js$/, "");

  const icon = (body, size = 16) =>
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`;
  const CARET = icon('<polyline points="6 9 12 15 18 9"></polyline>', 14);
  const EXTERNAL = icon(
    '<path d="M15 3h6v6"></path><path d="M10 14 21 3"></path><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>',
    13
  );
  const HELP = icon(
    '<circle cx="12" cy="12" r="10"></circle><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"></path><line x1="12" y1="17" x2="12.01" y2="17"></line>'
  );
  const MAP = icon(
    '<polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"></polygon><line x1="8" y1="2" x2="8" y2="18"></line><line x1="16" y1="6" x2="16" y2="22"></line>',
    18
  );

  const current = (key) => (key === page ? ' aria-current="page"' : "");
  const link = (key, href, label, attrs = "") =>
    `<a class="navLink" data-nav="${key}" href="${root + href || "./"}"${current(key)}${attrs}>${label}</a>`;

  // the tour, F.A.Q. and patch notes belong to the main app
  const helpMenu =
    page === "home"
      ? `<div class="helpMenu" id="help-menu">
          <button class="headerBtn helpToggle" id="help-menu-toggle" aria-expanded="false" aria-controls="help-menu-list">
            ${HELP}<span>Βοήθεια</span>${CARET}
          </button>
          <div class="helpMenuList" id="help-menu-list">
            <button class="tourBtn" id="tour-help" title="Περιήγηση">${MAP}<span>Οδηγίες χρήσης</span></button>
            <button id="genikes-help" title="Συχνές Ερωτήσεις">F.A.Q.</button>
            <button id="patch-help">Τι νέο υπάρχει;</button>
          </div>
        </div>`
      : "";

  const header = document.createElement("header");
  header.innerHTML = `
    <button class="nav-toggle" id="nav-toggle" aria-expanded="false" aria-controls="navButtons" aria-label="Μενού">
      <span></span><span></span><span></span>
    </button>
    <a class="brand" href="${root || "./"}" title="Αρχική">
      <img src="${root}images/logo.png" alt="" width="30" height="30" />
      <span>Βοηθ. ΑΞ.ΥΠ</span>
    </a>
    <nav class="navButtons" id="navButtons" aria-label="Κύριο μενού">
      ${link("home", "", "Αρχική")}
      ${link("tools", "tools/", "Εργαλεία PDF")}
      ${link("sketcher", "sketcher/", "Σκαρίφημα")}
      ${link("settings", "form/", "Ρυθμίσεις", ' id="settings-link" title="Στοιχεία υπηρεσίας και ανακριτικών"')}
      <a class="navLink" href="https://astynomoi.github.io/astynomika/" target="_blank" rel="noopener noreferrer" title="Ευρετήριο νομοθεσίας από την ομάδα ΑστυΝομικά">Νομοθεσία ${EXTERNAL}</a>
    </nav>
    <div class="headerEnd">
      ${helpMenu}
      <button class="theme-toggle" id="theme-toggle" title="Αλλαγή θέματος"></button>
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
