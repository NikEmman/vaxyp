import { startGuide } from "./tourGuide.js";
import {
  getPendingTour,
  clearPendingTour,
} from "./stateManager.js";
import { defaultData } from "./defaultData.js";
import {
  cleanSpaces,
  joinRankName,
  getOfficerParts,
} from "./formatters.js";
import { displayNotification } from "./wordGenerators.js";

document.addEventListener("DOMContentLoaded", () => {
  const pendingTour = getPendingTour();
  if (pendingTour) {
    clearPendingTour();
    startGuide(pendingTour, "form");
  }

  // Populate form fields from a data object, replacing any existing rows
  function populateForm(data) {
    document.getElementById("anakritikoiList").innerHTML = "";
    data.anakritikoi.forEach((value, index) => {
      const sexValue =
        data.anakrSex && data.anakrSex[index] ? data.anakrSex[index] : "Άντρας";
      addAnakritikoi(getOfficerParts(data, index), sexValue, index);
    });

    document.getElementById("ypiresia").value = data.ypiresia || "";
    document.getElementById("dAstynomias").value = data.dAstynomias || "";
    document.getElementById("geniki").value = data.geniki || "";
    document.getElementById("iatro").value = data.iatro || "";
    document.getElementById("doy").value = data.doy || "";
    document.getElementById("arthro").value = data.arthro || "";
    document.getElementById("merosSyntaksisEkthesis").value =
      data.merosSyntaksisEkthesis || "";
    document.getElementById("xronosPeratosis").value =
      Number(data.xronosPeratosis) || defaultData.xronosPeratosis;
    document.getElementById("eisaggeleiaProtodikon").value =
      data.eisaggeleiaProtodikon || "";
    document.getElementById("dieuthynsiYpiresias").value =
      data.dieuthynsiYpiresias || "";
    document.getElementById("tilefono").value = data.tilefono || "";
    document.getElementById("email").value = data.email || "";
    document.getElementById("amy").value = data.amy || "";
    document.getElementById("dioikitisName").value = data.dioikitisName || "";
    document.getElementById("dioikitisRank").value = data.dioikitisRank || "";
    document.getElementById("dioikitisSex").value = data.dioikitisSex || "Άντρας";
  }

  // Check if localStorage dataObject exists and populate form fields
  const savedData = localStorage.getItem("dataObject");
  if (savedData) {
    populateForm(JSON.parse(savedData));
  } else {
    addAnakritikoi();
  }

  // Upload an existing data.json backup to populate the form
  document.getElementById("localData").addEventListener("change", (event) => {
    const file = event.target.files[0];
    if (!file) return;

    if (file.type !== "application/json") {
      displayNotification("Επιτρέπονται μόνο αρχεία JSON.", "error");
      event.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const result = JSON.parse(e.target.result);

        const hasOfficers =
          result.anakritikoi &&
          Array.isArray(result.anakritikoi) &&
          result.anakritikoi.length > 0;
        const hasService = !!result.ypiresia;

        if (!hasOfficers || !hasService) {
          displayNotification(
            "Το αρχείο δεν περιέχει τα απαραίτητα στοιχεία (ανακριτικούς και υπηρεσία).",
            "error",
          );
          return;
        }

        localStorage.removeItem("anakr");
        localStorage.setItem("dataObject", JSON.stringify(result));
        populateForm(result);
        displayNotification("Τα στοιχεία φορτώθηκαν και αποθηκεύτηκαν.");
      } catch (error) {
        console.error("Parsing Error:", error);
        displayNotification("Το αρχείο δεν είναι έγκυρο JSON.", "error");
      }
    };
    reader.readAsText(file);
  });

  function textInput(name, placeholder, value, label) {
    const input = document.createElement("input");
    input.type = "text";
    input.name = name;
    input.placeholder = placeholder;
    input.value = value || "";
    input.setAttribute("aria-label", label);
    return input;
  }

  // One case (genitive or nominative): rank input + name input side by side
  function caseGroup(title, rankInput, nameInput) {
    const group = document.createElement("fieldset");
    group.className = "case-group";
    const legend = document.createElement("legend");
    legend.textContent = title;
    group.append(legend, rankInput, nameInput);
    return group;
  }

  function officerRows() {
    return [...document.querySelectorAll("#anakritikoiList .anakritikoi-row")];
  }

  // the last investigator cannot go: the reports always need one
  function syncRemoveButtons() {
    const rows = officerRows();
    rows.forEach((row) => {
      row.querySelector(".linkBtn").disabled = rows.length === 1;
    });
  }

  // savedIndex: the investigator's place in the saved list, so that the A/B
  // choice of the main page can follow them when rows are removed
  function addAnakritikoi(parts = {}, sexValue = "Άντρας", savedIndex = "") {
    const row = document.createElement("div");
    row.className = "anakritikoi-row";
    row.dataset.saved = savedIndex;

    const sex = document.createElement("label");
    sex.className = "field";
    const sexTitle = document.createElement("small");
    sexTitle.textContent = "Φύλο";
    const select = document.createElement("select");
    select.name = "anakrSex[]";
    ["Άντρας", "Γυναίκα"].forEach((value) => select.add(new Option(value)));
    select.value = sexValue;
    sex.append(sexTitle, select);

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "linkBtn danger";
    remove.textContent = "Αφαίρεση";
    remove.addEventListener("click", () => {
      row.remove();
      syncRemoveButtons();
    });

    row.append(
      sex,
      caseGroup(
        "Γενική",
        textInput("rankGen[]", "Αρχ/κα", parts.rankGen, "Βαθμός σε γενική"),
        textInput(
          "nameGen[]",
          "ΠΑΠΑΔΟΠΟΥΛΟΥ Νικολάου",
          parts.nameGen,
          "Ονοματεπώνυμο σε γενική",
        ),
      ),
      caseGroup(
        "Ονομαστική",
        textInput("rankNom[]", "Αρχ/κας", parts.rankNom, "Βαθμός σε ονομαστική"),
        textInput(
          "nameNom[]",
          "ΠΑΠΑΔΟΠΟΥΛΟΣ Νικόλαος",
          parts.nameNom,
          "Ονοματεπώνυμο σε ονομαστική",
        ),
      ),
      remove,
    );
    document.getElementById("anakritikoiList").appendChild(row);
    syncRemoveButtons();
  }

  document
    .getElementById("addAnakritikoi")
    .addEventListener("click", () => addAnakritikoi());

  // The main page remembers the A and B investigator by their place in the
  // list; after a removal the places shift, so the choice is moved along.
  function moveSelection() {
    const selection = JSON.parse(localStorage.getItem("anakr"));
    const rows = officerRows();
    if (selection) {
      const moved = (saved, fallback) => {
        const index = rows.findIndex(
          (row) => row.dataset.saved === String(saved),
        );
        return index === -1 ? Math.min(fallback, rows.length - 1) : index;
      };
      localStorage.setItem(
        "anakr",
        JSON.stringify({
          aAnakr: moved(selection.aAnakr, 0),
          bAnakr: moved(selection.bAnakr, 1),
        }),
      );
    }
    rows.forEach((row, index) => (row.dataset.saved = index));
  }

  document.getElementById("submitForm").addEventListener("click", function () {
    const storedData = JSON.parse(localStorage.getItem("dataObject"));
    const astynomikoi = storedData?.astynomikoi || [];
    const astynomikoiParts = storedData?.astynomikoiParts || [];
    const formData = new FormData(document.getElementById("dataForm"));
    const rankGen = formData.getAll("rankGen[]");
    const nameGen = formData.getAll("nameGen[]");
    const rankNom = formData.getAll("rankNom[]");
    const nameNom = formData.getAll("nameNom[]");
    const anakritikoiParts = rankGen.map((_, i) => ({
      rankGen: cleanSpaces(rankGen[i]),
      nameGen: cleanSpaces(nameGen[i]),
      rankNom: cleanSpaces(rankNom[i]),
      nameNom: cleanSpaces(nameNom[i]),
    }));
    const anakrSex = formData.getAll("anakrSex[]");
    const data = {
      // Joined strings kept for the initial text and older app versions
      anakritikoi: anakritikoiParts.map((p) => joinRankName(p.rankGen, p.nameGen)),
      astynomikoi: astynomikoi,
      astynomikoiParts: astynomikoiParts,
      anakritikoiEnikos: anakritikoiParts.map((p) =>
        joinRankName(p.rankNom, p.nameNom),
      ),
      anakritikoiParts: anakritikoiParts,
      anakrSex: anakrSex,
      ypiresia: formData.get("ypiresia").toUpperCase(),
      dAstynomias: formData.get("dAstynomias").toUpperCase(),
      geniki: formData.get("geniki").toUpperCase(),
      iatro: formData.get("iatro").toUpperCase(),
      doy: formData.get("doy"),
      arthro: formData.get("arthro"),
      merosSyntaksisEkthesis: formData.get("merosSyntaksisEkthesis"),
      xronosPeratosis:
        Number(formData.get("xronosPeratosis")) || defaultData.xronosPeratosis,
      eisaggeleiaProtodikon: formData.get("eisaggeleiaProtodikon"),
      dieuthynsiYpiresias: formData.get("dieuthynsiYpiresias"),
      tilefono: formData.get("tilefono").replace(/\s/g, ""),
      email: formData.get("email"),
      amy: formData.get("amy"),
      dioikitisName: formData.get("dioikitisName"),
      dioikitisRank: formData.get("dioikitisRank"),
      dioikitisSex: formData.get("dioikitisSex"),
    };
    // Save to local storage
    localStorage.setItem("dataObject", JSON.stringify(data));
    moveSelection();

    // Create a downloadable JSON file
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "data.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    displayNotification("Αποθηκεύτηκε. Κατέβηκε και το αντίγραφο data.json.");
  });
});
