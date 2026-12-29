// Announces the new design ahead of its release: a strip under the header of
// the main page and an item in the help menu, both opening its screenshots.
// To remove it once the new design is out, delete this file, comingSoon.css and
// images/preview/, and their two lines in index.html.
(function () {
  const HIDDEN_KEY = "comingSoonHidden";
  // the promise is "by the end of January": past that it would be wrong
  if (new Date() >= new Date(2027, 1, 1)) return;

  const SLIDES = [
    {
      img: "case",
      title: "Όλη η υπόθεση σε μία οθόνη",
      text: "Αριστερά ο παθών, ο δράστης, ο αστυνομικός και το όχημα, δεξιά οι εκθέσεις. Δεν αλλάζετε πια καρτέλες, και τα στοιχεία μένουν μέχρι να πατήσετε «Νέα υπόθεση» ή να κλείσετε τη σελίδα.",
    },
    {
      img: "search",
      title: "Βρίσκετε την έκθεση γράφοντας",
      text: "Οι εκθέσεις είναι χωρισμένες ανά είδος υπόθεσης, και η αναζήτηση ψάχνει σε όλες μαζί, με ή χωρίς τόνους. Το χρώμα δείχνει ποιανού τα στοιχεία μπαίνουν σε κάθε έκθεση.",
    },
    {
      img: "pdf",
      title: "Τα εργαλεία PDF δίπλα σας",
      text: "Όλα τα εργαλεία φαίνονται στα αριστερά, και αλλάζετε με ένα κλικ.",
    },
    {
      img: "sketch",
      title: "Πιο καθαρό σκαρίφημα",
      text: "Τα ίδια στοιχεία και εργαλεία, με πιο ήσυχη μπάρα και παλέτα που διαβάζεται εύκολα.",
    },
    {
      img: "dark",
      title: "Και σε σκούρο θέμα",
      text: "Για τη νυχτερινή βάρδια, όπως και σήμερα, από το κουμπί με το φεγγάρι.",
    },
  ];

  const dialog = document.createElement("dialog");
  dialog.id = "coming-soon-dialog";
  dialog.setAttribute("aria-labelledby", "coming-soon-title");
  dialog.innerHTML = `
    <div class="comingSoonHead">
      <div>
        <h2 id="coming-soon-title">Έρχεται νέα εμφάνιση έως το τέλος Ιανουαρίου</h2>
        <p>Οι εκθέσεις και οι ρυθμίσεις σας μένουν ίδιες. Δεν χρειάζεται να κάνετε τίποτα. Τα πρόσωπα στις εικόνες είναι φανταστικά.</p>
      </div>
      <button type="button" class="btn-secondary" data-close>Κλείσιμο</button>
    </div>
    <figure>
      <img width="1600" height="900" alt="" />
      <figcaption aria-live="polite"><strong></strong><span></span></figcaption>
    </figure>
    <div class="comingSoonNav">
      <button type="button" class="btn-secondary" data-step="-1">Προηγούμενη</button>
      <span></span>
      <button type="button" data-step="1">Επόμενη</button>
    </div>`;
  document.body.append(dialog);

  const img = dialog.querySelector("img");
  const [prev, next] = dialog.querySelectorAll("[data-step]");
  let index = 0;
  function show(i) {
    index = Math.max(0, Math.min(SLIDES.length - 1, i));
    const slide = SLIDES[index];
    img.src = `images/preview/${slide.img}.webp`;
    img.alt = `Εικόνα από τη νέα εμφάνιση: ${slide.title}`;
    dialog.querySelector("figcaption strong").textContent = slide.title;
    dialog.querySelector("figcaption span").textContent = slide.text;
    dialog.querySelector(".comingSoonNav span").textContent = `${index + 1} από ${SLIDES.length}`;
    prev.disabled = index === 0;
    next.disabled = index === SLIDES.length - 1;
  }
  // the pictures load only once someone asks for them
  function open() {
    show(0);
    dialog.showModal();
    next.focus();
  }

  dialog.addEventListener("click", (e) => {
    const step = e.target.closest("[data-step]");
    if (step) show(index + Number(step.dataset.step));
    else if (e.target === dialog || e.target.closest("[data-close]")) dialog.close();
  });
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") show(index + 1);
    if (e.key === "ArrowLeft") show(index - 1);
  });

  const menuItem = document.createElement("button");
  menuItem.textContent = "Έρχεται νέα εμφάνιση";
  menuItem.addEventListener("click", open);
  document.getElementById("help-menu-list").append(menuItem);

  if (localStorage.getItem(HIDDEN_KEY)) return;
  const strip = document.createElement("div");
  strip.className = "comingSoon";
  strip.innerHTML = `
    <p><strong>Έρχεται νέα εμφάνιση έως το τέλος Ιανουαρίου.</strong> Ίδιες εκθέσεις, όλα σε μία οθόνη.</p>
    <button type="button" data-open>Δείτε εικόνες</button>
    <button type="button" class="comingSoonHide" title="Απόκρυψη: θα τη βρείτε στη Βοήθεια" aria-label="Απόκρυψη ανακοίνωσης">&times;</button>`;
  strip.querySelector("[data-open]").addEventListener("click", open);
  strip.querySelector(".comingSoonHide").addEventListener("click", () => {
    localStorage.setItem(HIDDEN_KEY, "1");
    strip.remove();
  });
  document.querySelector("header").after(strip);
})();
