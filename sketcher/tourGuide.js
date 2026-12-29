const { driver } = window.driver.js;

function startSketcherTour() {
  // The first steps show the palette: if it's folded away, open it and
  // start once it has slid open, so the highlight fits it.
  const palette = document.getElementById("palette");
  if (palette.classList.contains("collapsed")) {
    const opened = (e) => {
      if (e.target !== palette || e.propertyName !== "width") return;
      palette.removeEventListener("transitionend", opened);
      startSketcherTour();
    };
    palette.addEventListener("transitionend", opened);
    document.getElementById("btn-palette-expand").click();
    return;
  }
  // The save/load and export steps point inside the «Αρχείο» menu, so
  // those open it (a click on the tour's buttons closes it again, like any
  // click outside it) and the rest keep it shut.
  const fileMenu = (open) => {
    if (document.getElementById("file-menu-list").hidden === open)
      document.getElementById("btn-file-menu").click();
  };
  const withFileMenu = (open) => ({ onHighlightStarted: () => fileMenu(open) });
  const selectionBar = document.getElementById("selection-bar");

  const tourDriver = driver({
    showProgress: true,
    progressText: "{{current}} από {{total}}",
    nextBtnText: "Επόμενο",
    prevBtnText: "Προηγούμενο",
    doneBtnText: "Τέλος",
    onDestroyed: () => {
      window.hideTourSample();
      fileMenu(false);
    },
    steps: [
      {
        element: "#palette",
        popover: {
          title: "1. Παλέτα στοιχείων",
          description:
            "Εδώ θα βρείτε όλα τα διαθέσιμα στοιχεία του σκαριφήματος, χωρισμένα σε κατηγορίες (δρόμοι, στροφές, νησίδες, διαγραμμίσεις, πινακίδες, οχήματα κ.ά.). Χρησιμοποιήστε την αναζήτηση ή το αναπτυσσόμενο μενού για να βρείτε γρήγορα αυτό που ψάχνετε, και σύρετέ το πάνω στον καμβά (ή κάντε κλικ για να μπει στο κέντρο). Για περισσότερο χώρο, η παλέτα κρύβεται με το κουμπί στη δεξιά της άκρη ή με το πλήκτρο P, και ξανανοίγει με το ίδιο κουμπί, με κλικ στη λωρίδα που μένει ή με P.",
          side: "right",
          align: "start",
        },
      },
      {
        element: ".segment-length-control",
        popover: {
          title: "2. Μήκος τμήματος",
          description:
            "Στοιχεία όπως ευθείες δρόμου, σιδηροδρομικές γραμμές, νησίδες, ίχνη φρεναρίσματος, γραμμές ή καμπύλες μπορούν να προστεθούν με προσαρμοσμένο μήκος. Ρυθμίστε το μήκος εδώ (με το slider ή γράφοντας τον αριθμό) πριν σύρετε το αντίστοιχο στοιχείο στον καμβά. Στα τετράγωνα και ορθογώνια της κατηγορίας «Σχήματα» (π.χ. για κτίρια) ορίζει το μέγεθος της πλευράς. Στις καμπύλες, σύρετε την πορτοκαλί λαβή στη μέση τους για να αλλάξετε πόσο καμπυλώνουν.",
          side: "right",
          align: "start",
        },
      },
      {
        // The first length badge actually showing (the palette may be
        // filtered or scrolled); falls back to the whole palette if the
        // current category has none.
        element: () =>
          [...document.querySelectorAll(".length-badge")].find((b) => b.offsetParent !== null) ||
          document.getElementById("palette"),
        popover: {
          title: "3. Ένδειξη μήκους",
          description:
            "Τα στοιχεία της παλέτας με αυτή την ένδειξη στα δεξιά τους παίρνουν το μέγεθός τους από το «Μήκος τμήματος». Ο αριθμός δείχνει το μήκος με το οποίο θα προστεθούν (ή την πλευρά, στα τετράγωνα και ορθογώνια) και αλλάζει μαζί με το slider. Τα υπόλοιπα στοιχεία έχουν σταθερό, ρεαλιστικό μέγεθος.",
          side: "right",
        },
      },
      {
        element: "#toolbar-tools-group",
        popover: {
          title: "4. Εργαλεία",
          description:
            "Επιλογή (V): με αυτή, το σύρσιμο σε κενό σημείο επιλέγει πολλά στοιχεία μαζί· χωρίς αυτή, μετακινεί τον καμβά. Μέτρηση απόστασης (M): σύρετε από το ένα σημείο στο άλλο· με διπλό κλικ σε μια μέτρηση γράφετε δικό σας κείμενο αντί για τον αριθμό. Γόμα (E). Αναίρεση (Ctrl+Z) και Ακύρωση αναίρεσης (Ctrl+Y), για να ξαναγίνει ό,τι αναιρέσατε κατά λάθος. Επικόλληση (Ctrl+V): στη θέση του ποντικιού, μετά από Αντιγραφή. Τέλος, ο διακόπτης για εμφάνιση/απόκρυψη του κανάβου (H).",
          side: "bottom",
          align: "start",
        },
      },
      {
        // The bar only exists while something is selected: if nothing is, a
        // sample car is selected for as long as this step lasts.
        element: () => {
          window.showTourSample();
          return selectionBar;
        },
        disableActiveInteraction: true,
        onDeselected: () => window.hideTourSample(),
        popover: {
          title: "5. Μπάρα επιλογής",
          description:
            "Όταν επιλέγετε ένα ή περισσότερα στοιχεία, εμφανίζεται ακριβώς από κάτω τους μια μικρή μπάρα με: Περιστροφή αριστερά/δεξιά κατά 45°, Αντιγραφή (Ctrl+C), Αντίγραφο δίπλα στο πρωτότυπο (Ctrl+D) και Διαγραφή (Delete). Σε πλαίσιο κειμένου η ίδια μπάρα έχει και έντονα, πλάγια, υπογράμμιση (Ctrl+B / Ctrl+I / Ctrl+U) και μέγεθος γραμμάτων: εφαρμόζονται σε όλο το κείμενο ή, αν πρώτα μαρκάρετε ένα κομμάτι του ενώ γράφετε, μόνο σε αυτό.",
          side: "right", // above would cover the selected object
        },
      },
      {
        element: "#toolbar-map-group",
        popover: {
          title: "6. Χάρτης φόντου",
          description:
            "Βάλτε κάτω από το σκαρίφημα ένα στιγμιότυπο του χάρτη του σημείου (π.χ. από το Google Maps): με αυτό το κουμπί, με Ctrl+V ή σύροντας το αρχείο στον καμβά. Μετά βαθμονομήστε τον, σύροντας μια γραμμή πάνω σε απόσταση που γνωρίζετε (π.χ. πλάτος δρόμου) και δίνοντας τα μέτρα της, ώστε οχήματα και δρόμοι να έχουν το σωστό μέγεθος πάνω του. Μπορείτε επίσης να τον μετακινήσετε ή να τον περιστρέψετε και να ρυθμίσετε πόσο ορατός είναι. Για πιο καθαρό χάρτη, πριν τραβήξετε το στιγμιότυπο μεγεθύνετε όσο γίνεται στο Google Maps (και βάλτε το ζουμ του browser στο 200% με Ctrl +), και μετά τη βαθμονόμηση πατήστε «1:1». Ο χάρτης δεν αποθηκεύεται μαζί με το σκαρίφημα.",
          side: "bottom",
        },
        ...withFileMenu(false),
      },
      {
        element: ".zoom-control",
        popover: {
          title: "7. Ζουμ",
          description:
            "Μεγέθυνση και σμίκρυνση όλου του σκαριφήματος, με τα κουμπιά ή με Ctrl + / Ctrl −· με Ctrl+0 επιστρέφει στο αρχικό. Ο αριθμός είναι η κλίμακα σε pixel ανά μέτρο.",
          side: "top",
          align: "end",
        },
        ...withFileMenu(false),
      },
      {
        element: "#btn-save-sketch",
        popover: {
          title: "8. Αρχείο: Αποθήκευση & Φόρτωση",
          description:
            "Στο μενού «Αρχείο» αποθηκεύετε το τρέχον σκαρίφημα με ένα όνομα ώστε να συνεχίσετε αργότερα, ή φορτώνετε ένα που έχετε ήδη αποθηκεύσει. Τα σκαριφήματα αποθηκεύονται τοπικά στον browser σας. Δεν χρειάζεται νέα αποθήκευση κάθε φορά: μόλις αποθηκεύσετε ένα σκαρίφημα (ή το φορτώσετε σε άδειο καμβά), η Αποθήκευση ανοίγει με το όνομά του ήδη συμπληρωμένο· πατήστε Enter για να το ενημερώσετε, ή γράψτε άλλο όνομα για νέο αντίγραφο. Με Ctrl+S αποθηκεύεται κατευθείαν. Κάτω από το όνομα θα βρείτε και τα υπόλοιπα αποθηκευμένα σκαριφήματα, με κουμπί «Αντικατάσταση» για οποιοδήποτε από αυτά.",
          side: "left",
          align: "start",
        },
        ...withFileMenu(true),
      },
      {
        element: "#btn-export",
        popover: {
          title: "9. Αρχείο: Εξαγωγή",
          description:
            "Όταν ολοκληρώσετε το σκαρίφημά σας, εξάγετέ το σε αρχείο εικόνας (PNG) ή εγγράφου (PDF). Και τα δύο βγαίνουν σε οριζόντια σελίδα A4, έτοιμα για εκτύπωση: το σκαρίφημα μεγεθύνεται ή σμικρύνεται ώστε να γεμίζει τη σελίδα (μικρά σκαριφήματα μεγεθύνονται έως 3 φορές). Οι αποστάσεις που έχετε μετρήσει εμφανίζονται κανονικά στις ενδείξεις τους. Στο τέλος του μενού, ο Καθαρισμός σβήνει όλο το σκαρίφημα (αναιρείται με Ctrl+Z).",
          side: "left",
          align: "start",
        },
        ...withFileMenu(true),
      },
    ],
  });
  tourDriver.drive();
}

function initSketcherTourGuide() {
  document
    .getElementById("tour-help")
    .addEventListener("click", startSketcherTour);
}

initSketcherTourGuide();
