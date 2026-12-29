// The list of PDF tools beside every tool page, so switching tools doesn't go
// through the hub. Load it as a plain <script> right after navbar.js, with
// data-tool naming the current one. The hub (tools/index.html) has its own cards.
(function () {
  const current = document.currentScript.dataset.tool;

  const GROUPS = [
    {
      title: "Σελίδες",
      tools: [
        {
          slug: "split",
          label: "Διαχωρισμός σελίδων",
          icon: '<path d="M6 3v18M18 3v18M3 9h18M3 15h18" />',
        },
        {
          slug: "remove",
          label: "Διαγραφή σελίδων",
          icon: '<polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />',
        },
        {
          slug: "arrange",
          label: "Αναδιάταξη σελίδων",
          icon: '<path d="M3 12h18M3 6h18M3 18h18" /><path d="M15 9l3-3-3-3M15 21l3-3-3-3" />',
        },
        {
          slug: "rotate",
          label: "Περιστροφή σελίδων",
          icon: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" />',
        },
      ],
    },
    {
      title: "Αρχεία",
      tools: [
        {
          slug: "merge",
          label: "Συγχώνευση PDF",
          icon: '<path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" /><path d="M12 8v8M8 12h8" />',
        },
        {
          slug: "compress",
          label: "Συμπίεση PDF",
          icon: '<polyline points="4 14 10 14 10 20" /><polyline points="20 10 14 10 14 4" /><line x1="14" y1="10" x2="21" y2="3" /><line x1="3" y1="21" x2="10" y2="14" />',
        },
        {
          slug: "unlock",
          label: "Ξεκλείδωμα PDF",
          icon: '<rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 9.9-1" />',
        },
      ],
    },
    {
      title: "Μετατροπές",
      tools: [
        {
          slug: "to-image",
          label: "PDF σε εικόνα",
          icon: '<rect x="3" y="3" width="18" height="18" rx="2" ry="2" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" />',
        },
        {
          slug: "to-word",
          label: "PDF σε Word",
          icon: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><polyline points="8 12 9.5 18 12 14 14.5 18 16 12" />',
        },
        {
          slug: "from-image",
          label: "Εικόνα σε PDF",
          icon: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="12" y1="18" x2="12" y2="12" /><line x1="9" y1="15" x2="15" y2="15" />',
        },
        {
          slug: "ocr",
          label: "Ανάγνωση κειμένου από εικόνα",
          icon: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" /><polyline points="14 2 14 8 20 8" /><line x1="8" y1="13" x2="16" y2="13" /><line x1="8" y1="17" x2="16" y2="17" /><line x1="8" y1="9" x2="10" y2="9" />',
        },
      ],
    },
  ];

  const link = ({ slug, label, icon }) => `
    <a href="../${slug}/"${slug === current ? ' aria-current="page"' : ""}>
      <svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>${label}
    </a>`;

  const nav = document.createElement("nav");
  nav.className = "tool-list";
  nav.setAttribute("aria-label", "Εργαλεία PDF");
  nav.innerHTML =
    '<a class="tool-list-all" href="../">Εργαλεία PDF</a>' +
    GROUPS.map((g) => `<h2>${g.title}</h2>${g.tools.map(link).join("")}`).join("");
  document.currentScript.after(nav);

  // the upload area is a plain box: let the keyboard reach it too
  document.addEventListener("DOMContentLoaded", () => {
    const zone = document.getElementById("upload-zone");
    if (!zone) return;
    zone.tabIndex = 0;
    zone.setAttribute("role", "button");
    zone.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      zone.click();
    });
  });
})();
