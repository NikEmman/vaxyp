// The list of documents: one type of case at a time, or a search over all of
// them. The buttons are in index.html; data-cat says which types they are for.
const CATEGORY_KEY = "vaxyp-category";

// "Σύλληψης" is found by "συλληψ": no accents, one kind of sigma
const plain = (text) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ς/g, "σ")
    .trim();

const inCategory = (el, category) =>
  el.dataset.cat.split(" ").includes(category);

export function setupDocuments() {
  const search = document.getElementById("doc-search");
  const list = document.getElementById("docs-list");
  const noDocs = document.getElementById("no-docs");
  const groups = [...list.querySelectorAll(".docGroup")];
  const tabs = [...document.querySelectorAll("#cats [data-show]")];
  let category = "basic";

  function render() {
    const words = plain(search.value).split(/\s+/).filter(Boolean);
    groups.forEach((group) => {
      const heading = plain(group.querySelector("h3").textContent);
      const docs = [...group.querySelectorAll(".doc")];
      docs.forEach((doc) => {
        const text = `${plain(doc.textContent)} ${heading}`;
        const shown = words.length
          ? words.every((word) => text.includes(word))
          : inCategory(doc, category);
        doc.classList.toggle("hidden", !shown);
      });
      // the user's own templates are a group without documents
      const shown = words.length
        ? docs.some((doc) => !doc.classList.contains("hidden")) ||
          (!docs.length && words.every((word) => heading.includes(word)))
        : inCategory(group, category);
      group.classList.toggle("hidden", !shown);
    });
    noDocs.classList.toggle(
      "hidden",
      groups.some((group) => !group.classList.contains("hidden")),
    );
    tabs.forEach((tab) =>
      tab.setAttribute(
        "aria-pressed",
        String(!words.length && tab.dataset.show === category),
      ),
    );
  }

  function showCategory(name) {
    category = name;
    localStorage.setItem(CATEGORY_KEY, name);
    search.value = "";
    render();
    list.scrollTop = 0;
  }

  tabs.forEach((tab) =>
    tab.addEventListener("click", () => showCategory(tab.dataset.show)),
  );
  search.addEventListener("input", render);
  search.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      search.value = "";
      render();
    }
    // on to the first match, where a second Enter downloads it
    if (e.key === "Enter" && search.value.trim()) {
      e.preventDefault();
      list.querySelector(".docGroup:not(.hidden) .doc:not(.hidden)")?.focus();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest("input, textarea, select, dialog")) return;
    e.preventDefault();
    search.focus();
  });

  const saved = localStorage.getItem(CATEGORY_KEY);
  if (tabs.some((tab) => tab.dataset.show === saved)) category = saved;
  render();
}
