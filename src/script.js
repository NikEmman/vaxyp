import ektheseis from "./ektheseis.js";
import { defaultAstynomikos } from "./defaultData.js";
import { applyAllGrammar, toGenitiveMale } from "./grammar.js";
import {
  generateWord,
  processDocument,
  displayNotification,
  copyToClipboard,
} from "./wordGenerators.js";
import {
  formatTime,
  getNextDay,
  capitalize,
  getOfficerParts,
  shortenFormattedPerson,
  formatVehicleInfo,
  parseVehicleInfo,
  ownerGenitive,
  cleanSpaces,
  joinRankName,
  joinOfficerText,
  splitOfficerText,
  getAstynomikosParts,
  calculateAge,
  formatSuspectsForKatagrafi,
  PERSON_FIELDS,
} from "./formatters.js";
import {
  getData,
  getState,
  getAnakritikoiSelection,
  saveData,
} from "./stateManager.js";
import { initTourGuide } from "./tourGuide.js";
import { setupPeople } from "./people.js";
import { setupDocuments } from "./documents.js";

let today = new Date();

let data = getData();
let state = getState(data, today);

function readFileAsArrayBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

function isArrestDocument(fileName) {
  const normalized = fileName
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, ""); // strip combining diacritics (e.g. tonos)
  return normalized.includes("συλληψ");
}

// Puts a person's fields on the shared state for the templates. Fields the
// person doesn't have are blanked, not left over from the previous person.
function applyPerson(person) {
  PERSON_FIELDS.forEach((key) => {
    state[key] = person?.[key] ?? "";
  });
}

async function handleDocxUpload(event) {
  const files = event.target.files;
  if (!files.length) return;

  const sortedFiles = Array.from(files).sort((a, b) =>
    a.name.localeCompare(b.name, "el"),
  );

  const data = getData();
  const dataSource = document.getElementById("docx-replacement-source").value;
  const personData =
    dataSource === "victimData" ? state.victimData : state.ypoptosData;
  applyPerson(personData);
  const missingPerson = !personData.surname;
  const surnameSuffix = missingPerson ? "" : `-${personData.surname}`;

  applyAstynomikosShort();
  applyTrafficFields(); // ends with applyAllGrammar

  for (const file of sortedFiles) {
    try {
      state.initial = constructInitialText();
      state.timeStart = formatTime(today, state.timePassed);
      state.timeEnd = formatTime(
        today,
        data.xronosPeratosis + state.timePassed,
      );
      if (isArrestDocument(file.name)) {
        state.arrestTime = formatTime(today, state.timePassed - 5);
      }

      const arrayBuffer = await readFileAsArrayBuffer(file);

      const modifiedDocx = await processDocument(arrayBuffer, state);
      const blob = new Blob([modifiedDocx], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const originalName = file.name.replace(".docx", "");
      a.download = `${originalName}${surnameSuffix}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      state.timePassed += data.xronosPeratosis * 2;

      const notificationText = `Κατέβηκε επιτυχώς το ${originalName}${surnameSuffix}.docx`;
      displayNotification(notificationText);
    } catch (error) {
      console.error("Error processing document:", error);
      displayNotification(`Σφάλμα στο ${file.name}: ${error.message}`, "error");
    }
  }

  // the missing person is the louder of the two, so it is reported last
  reportAstynomikosPlaceholders();
  if (missingPerson) {
    const docText =
      sortedFiles.length === 1 ? "Το έγγραφο κατέβηκε" : "Τα έγγραφα κατέβηκαν";
    const notificationText = `Προσοχή: ${docText} χωρίς στοιχεία ${dataSource === "victimData" ? "παθόντα" : "δράστη"}.`;
    displayNotification(notificationText, "warning");
  }

  event.target.value = "";
  refreshInitialText();
  renderStatus();
}

// Help dropdown in the header (on narrow screens its items are listed inline)
const helpMenu = document.getElementById("help-menu");
const helpMenuToggle = document.getElementById("help-menu-toggle");

function setHelpMenuOpen(open) {
  helpMenu.classList.toggle("open", open);
  helpMenuToggle.setAttribute("aria-expanded", String(open));
}
helpMenuToggle.addEventListener("click", (e) => {
  e.stopPropagation();
  setHelpMenuOpen(!helpMenu.classList.contains("open"));
});
document.getElementById("help-menu-list").addEventListener("click", (e) => {
  if (e.target.closest("button")) setHelpMenuOpen(false);
});
document.addEventListener("click", (e) => {
  if (!helpMenu.contains(e.target)) setHelpMenuOpen(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") setHelpMenuOpen(false);
});

const anakritikosSelect = document.querySelector("#anakritikos");
const bAnakritikosSelect = document.querySelector("#anakritikos-b");

const paintSelectMenus = () => {
  anakritikosSelect.innerHTML = "";
  bAnakritikosSelect.innerHTML = "";
  const selectA = getAnakritikoiSelection().aAnakr;
  const selectB = getAnakritikoiSelection().bAnakr;

  state.anakritikoi.forEach((anakritikos, index) => {
    const optionText = getOfficerParts(state, index).nameNom;

    // Populate a anakr select
    const anakr = document.createElement("option");
    anakr.value = anakritikos;
    anakr.textContent = optionText;
    //set data value for sex
    const sex = state.anakrSex ? state.anakrSex[index] : "Άντρας";
    anakr.setAttribute("data-sex", sex);
    if (index === selectA) {
      anakr.setAttribute("selected", "");
    }
    anakritikosSelect.appendChild(anakr);

    // Populate b anakr select
    const bAnakr = document.createElement("option");
    bAnakr.value = anakritikos;
    bAnakr.textContent = optionText;
    bAnakr.setAttribute("data-sex", sex);

    if (index === selectB) {
      bAnakr.setAttribute("selected", "");
    }
    bAnakritikosSelect.appendChild(bAnakr);
  });
};
paintSelectMenus();

// Nominative rank/name of the selected A officer, for the document templates
function applySelectedOfficer() {
  const { rankNom, nameNom } = getOfficerParts(
    state,
    anakritikosSelect.selectedIndex,
  );
  state.rank = rankNom;
  state.anakritikosName = nameNom;
  state.anakritikos = `${rankNom} ${nameNom}`.trim();
}

const initialText = document.getElementById("initial");
const timeOffset = document.getElementById("time-offset");
const clock = document.getElementById("clock");

// The text is cut to one line to save space; clicking shows all of it
initialText.addEventListener("click", () => {
  const expanded = initialText.classList.toggle("expanded");
  initialText.setAttribute("aria-expanded", String(expanded));
});

// The top text shows the time of the latest report, so it has to follow every
// download, not only investigator changes
function refreshInitialText() {
  initialText.textContent = constructInitialText();
  timeOffset.textContent = state.timePassed > 0 ? `+${state.timePassed}′` : "";
  clock.textContent = formatTime(today, state.timePassed);
}

function constructInitialText() {
  const arthro = state.arthro ? capitalize(state.arthro) : "Στην";
  // Access the data-sex attribute of the currently SELECTED option
  const sexA = anakritikosSelect.selectedOptions[0].dataset.sex;
  const sexB = bAnakritikosSelect.selectedOptions[0].dataset.sex;

  const arthroAnakrA = sexA === "Γυναίκα" ? "της" : "του";
  const arthroAnakrB = sexB === "Γυναίκα" ? "της" : "του";
  const paristameniB = sexB === "Γυναίκα" ? "παρισταμένης" : "παρισταμένου";

  return `${arthro} ${state.merosSyntaksisEkthesis} σήμερα την ${
    state.day
  }η του μήνα ${state.month} του έτους ${state.year} ημέρα ${
    state.dayName
  } και ώρα ${formatTime(
    today,
    state.timePassed,
  )} ενώπιον εμού, ${arthroAnakrA} ${anakritikosSelect.value} του ${
    data.ypiresia
  }, ${paristameniB} και ${arthroAnakrB} ${bAnakritikosSelect.value} `;
}

// Διαγραφή only applies to an officer picked from the list
function syncDeleteButtons() {
  deleteBtn.disabled = astynomikosSelect.value === "placeholder";
}

//dilosi apoleias

const apolesthen = document.getElementById("apolesthen");
apolesthen.addEventListener("input", () => {
  state.apolesthen = apolesthen.value;
});

const protokolo = document.getElementById("protokolo");
protokolo.addEventListener("input", () => {
  state.protokolo = protokolo.value;
});
const protokoloEndo = document.getElementById("protokoloEndo");
protokoloEndo.addEventListener("input", () => {
  state.protokoloEndo = protokoloEndo.value;
});

// Apodexetai radio buttons for endooikogeniaki
const apodexetaiRadioButtons = document.querySelectorAll(
  'input[name="apodexetai"]',
);

function updateVariables() {
  const selected = document.querySelector(
    'input[name="apodexetai"]:checked',
  ).value;

  // Logic for "apodexetai" variable
  // If Yes or enMeri, it's empty. Otherwise (No), it's "ΔΕΝ"
  if (selected === "Yes" || selected === "enMeri") {
    state.apodexetai = "";
  } else {
    state.apodexetai = "ΔΕΝ";
  }

  // Logic for "enMeri" variable
  // If Yes or No, it's empty. Otherwise (enMeri), it's "ΕΝ ΜΕΡΗ"
  if (selected === "Yes" || selected === "No") {
    state.enMeri = "";
  } else {
    state.enMeri = "ΕΝ ΜΕΡΗ";
  }
}

// Attach an event listener to every apodexetai radio button
apodexetaiRadioButtons.forEach((radio) => {
  radio.addEventListener("change", updateVariables);
});

// Run once on page load to set initial values based on the 'checked' attribute
updateVariables();

// Initial setup
refreshInitialText();

// Update text when anakritikos selections change
anakritikosSelect.addEventListener("change", (e) => {
  refreshInitialText();
  applySelectedOfficer();
  let anakritikoiSelections = JSON.parse(localStorage.getItem("anakr")) || {};
  anakritikoiSelections.aAnakr = e.target.selectedIndex;
  state.aAnakrSex = e.target.selectedOptions[0].dataset.sex;

  localStorage.setItem("anakr", JSON.stringify(anakritikoiSelections));
});

bAnakritikosSelect.addEventListener("change", (e) => {
  refreshInitialText();
  const anakritikoiSelections = JSON.parse(localStorage.getItem("anakr")) || {};
  anakritikoiSelections.bAnakr = e.target.selectedIndex;
  state.bAnakrSex = e.target.selectedOptions[0].dataset.sex;
  localStorage.setItem("anakr", JSON.stringify(anakritikoiSelections));
});

// Takes the current time and starts the reports' clock over
function resetClock() {
  //get a new timestamp
  today = new Date();
  //reset time passed
  state.timePassed = 0;
  // the clock moved back to the new timestamp, so the slot follows it
  state.timeStart = formatTime(today, state.timePassed);
  refreshInitialText();
  document
    .querySelectorAll("[data-done]")
    .forEach((button) => delete button.dataset.done);
  renderStatus();
}
document
  .getElementById("refresh-initial")
  .addEventListener("click", resetClock);

const copyInitialBtn = document.getElementById("copy-initial");
copyInitialBtn.addEventListener("click", () => {
  const text = constructInitialText().replace(/(\r\n|\n|\r|\s{2,})/gm, " ");
  copyToClipboard(text, copyInitialBtn);
});

// officer fields: rank + name inputs and a details textarea, joined into the
// single paragraph stored in astynomikoi and used by {astynomikos}
const astynomikosRank = document.getElementById("astynomikos-rank");
const astynomikosName = document.getElementById("astynomikos-name");
const astynomikosSex = document.getElementById("astynomikos-sex");
const astynomikosAit = document.getElementById("astynomikos-ait");
const clipboardAstynomikos = document.querySelector(
  ".clipboard-id-astynomikos",
);
const astynomikosSelect = document.getElementById("astynomikoi");
const defaultAstynomikosParts = splitOfficerText(defaultAstynomikos);

function readAstynomikosFields() {
  return {
    rank: cleanSpaces(astynomikosRank.value),
    name: cleanSpaces(astynomikosName.value),
    details: cleanSpaces(clipboardAstynomikos.value),
    sex: astynomikosSex.value,
    nameAit: cleanSpaces(astynomikosAit.value),
  };
}

function astynomikosForDocs() {
  const parts = readAstynomikosFields();
  return {
    ...parts,
    rank: parts.rank || defaultAstynomikosParts.rank,
    name: parts.name || defaultAstynomikosParts.name,
  };
}

// True while either the rank or the name is still empty: astynomikosForDocs()
// falls back per field, so one blank is enough for a placeholder to go out
function astynomikosMissing() {
  const { rank, name } = readAstynomikosFields();
  return !rank || !name;
}

// Only one notification is on screen at a time, so the warning cannot be shown
// before the download or the success message would bury it. The documents that
// use the officer raise this flag on their way out and download() reports it
// once the file is there, the way the bulk upload warns about a missing person.
// holds the officer line as it went into the document, so the warning names the
// placeholder actually used - "ΥΑ ΕΠΙΘΕΤΟ Όνομα" when only the name is blank
let officerPlaceholdersUsed = "";

function flagAstynomikosMissing() {
  if (!astynomikosMissing()) return;
  const { rank, name } = astynomikosForDocs();
  officerPlaceholdersUsed = joinRankName(rank, name);
}

// The flag belongs to the attempt that raised it, so it is cleared here either
// way: a report that failed must not leave the warning behind for the next one.
function reportAstynomikosPlaceholders(notify = true) {
  const used = officerPlaceholdersUsed;
  officerPlaceholdersUsed = "";
  if (!used || !notify) return;
  displayNotification(
    `Προσοχή: η έκθεση κατέβηκε χωρίς πλήρη στοιχεία αστυνομικού, με ${used}.`,
    "warning",
  );
}

// Everyone a report prints details of (data-uses in index.html), in the order
// of the case file. Most print one person, who is then just their data-person.
const CASE_PARTS = {
  victim: "παθών",
  suspect: "δράστης",
  suspects: "δράστης",
  officer: "αστυνομικός",
  vehicle: "όχημα",
};
const docParts = (button) =>
  (button.dataset.uses || button.dataset.person).split(" ");

document.querySelectorAll(".doc").forEach((button) => {
  const stripes = document.createElement("span");
  stripes.className = "stripes";
  docParts(button).forEach((part) => {
    const stripe = document.createElement("span");
    stripe.dataset.part = part;
    stripes.append(stripe);
  });
  button.prepend(stripes);
  // the longest note renderStatus() can give it, see home.css
  button.dataset.longest = docParts(button)
    .map((part) => `λείπει ${CASE_PARTS[part]}`)
    .sort((a, b) => b.length - a.length)[0];
});

function syncAstynomikosState() {
  state.astynomikos = joinOfficerText(astynomikosForDocs());
  state.astynomikosSex = astynomikosSex.value;
  document
    .getElementById("officer-card")
    .classList.toggle("isFilled", !astynomikosMissing());
  renderStatus();
}

// sex defaults to male for officers saved before it existed
function fillAstynomikosFields({ rank, name, details, sex, nameAit }) {
  astynomikosRank.value = rank || "";
  astynomikosName.value = name || "";
  clipboardAstynomikos.value = details || "";
  astynomikosSex.value = sex || "Άντρας";
  astynomikosAit.value = nameAit || "";
  syncAstynomikosState();
}

function resetAstynomikosFields() {
  fillAstynomikosFields({ details: defaultAstynomikosParts.details });
}

// For the reports about the officer alone: names the file after them
function astynomikosAsPerson() {
  return { surname: astynomikosForDocs().name.split(" ")[0] };
}

// Short form for arrest/seizure documents, e.g. "Υ/Α ΠΑΠΑΣ Γεώργιος"
function astynomikosShort() {
  const { rank, name } = astynomikosForDocs();
  return joinRankName(rank, name);
}

// Short forms used by the arrest/seizure templates and custom templates:
// {astynomShort} nominative, {astynomShortAit} accusative or nominative fallback
function applyAstynomikosShort() {
  state.astynomShort = astynomikosShort();
  state.astynomShortAit = readAstynomikosFields().nameAit || state.astynomShort;
  flagAstynomikosMissing();
}

// Parts for every saved officer, normalising legacy text-only entries so the
// two arrays stay aligned before they are modified
function allAstynomikoiParts() {
  return state.astynomikoi.map((_, i) => getAstynomikosParts(state, i));
}

resetAstynomikosFields();

// The officer fields are rarely edited, so they stay collapsed until needed
const astynomikosBody = document.getElementById("astynomikos-body");
const astynomikosToggle = document.getElementById("astynomikos-toggle");

function setAstynomikosExpanded(open) {
  astynomikosBody.classList.toggle("hidden", !open);
  astynomikosToggle.setAttribute("aria-expanded", String(open));
}
astynomikosToggle.addEventListener("click", () => {
  setAstynomikosExpanded(astynomikosBody.classList.contains("hidden"));
});

[astynomikosRank, astynomikosName, clipboardAstynomikos, astynomikosAit].forEach(
  (field) => field.addEventListener("input", syncAstynomikosState),
);
astynomikosSex.addEventListener("change", syncAstynomikosState);

// Pasting a whole paragraph over the details, with rank and name still empty,
// splits it into the three fields
clipboardAstynomikos.addEventListener("paste", (e) => {
  const pasted = e.clipboardData.getData("text");
  const replacesAll =
    clipboardAstynomikos.selectionStart === 0 &&
    clipboardAstynomikos.selectionEnd === clipboardAstynomikos.value.length;
  if (
    astynomikosRank.value.trim() ||
    astynomikosName.value.trim() ||
    !replacesAll ||
    !pasted.includes(",")
  ) {
    return;
  }
  e.preventDefault();
  const { sex, nameAit } = readAstynomikosFields();
  fillAstynomikosFields({ ...splitOfficerText(pasted), sex, nameAit });
  displayNotification(
    "Το κείμενο χωρίστηκε σε βαθμό, ονοματεπώνυμο και στοιχεία. Ελέγξτε τα πεδία.",
  );
});

//save officer button
const storeOfficerBtn = document.querySelector(".save-astynomikos");

// Saving a selected officer overwrites it, so the button says so
function updateOfficerSaveLabel() {
  storeOfficerBtn.textContent =
    astynomikosSelect.value === "placeholder" ? "Αποθήκευση" : "Ενημέρωση";
  syncDeleteButtons();
}
storeOfficerBtn.addEventListener("click", () => {
  const parts = readAstynomikosFields();
  if (!parts.rank || !parts.name) {
    displayNotification(
      "Συμπληρώστε βαθμό και ονοματεπώνυμο αστυνομικού.",
      "error",
    );
    return;
  }
  const localStorageData = getData();
  const selectedValue = astynomikosSelect.value;
  const astynomikoiParts = allAstynomikoiParts();
  const text = joinOfficerText(parts);
  state.astynomikos = text;

  if (selectedValue === "placeholder") {
    // Add a new officer to the end of the list
    state.astynomikoi.push(text);
    astynomikoiParts.push(parts);
  } else {
    // Replace the officer at the selected index
    const index = parseInt(selectedValue);
    state.astynomikoi[index] = text;
    astynomikoiParts[index] = parts;
  }
  state.astynomikoiParts = astynomikoiParts;

  saveData(localStorageData, {
    astynomikoi: state.astynomikoi,
    astynomikoiParts: astynomikoiParts,
  });

  // Re-draw the menu to reflect changes
  paintAstynomikosSelect();

  //Keep the selection (a new officer becomes the last entry)
  astynomikosSelect.value =
    selectedValue === "placeholder"
      ? String(state.astynomikoi.length - 1)
      : selectedValue;
  updateOfficerSaveLabel();
});

astynomikosSelect.addEventListener("change", (e) => {
  updateOfficerSaveLabel();
  if (e.target.value === "placeholder") {
    resetAstynomikosFields();
    setAstynomikosExpanded(true);
    return;
  }
  fillAstynomikosFields(getAstynomikosParts(state, parseInt(e.target.value)));
});
function paintAstynomikosSelect() {
  // Clear all options but the first:
  const firstOption = astynomikosSelect.firstElementChild;
  astynomikosSelect.innerHTML = "";
  astynomikosSelect.appendChild(firstOption);
  if (state.astynomikoi) {
    state.astynomikoi.forEach((_, index) => {
      const { rank, name } = getAstynomikosParts(state, index);
      const astynomikosOption = document.createElement("option");
      astynomikosOption.value = index;
      astynomikosOption.innerText = joinRankName(rank, name);
      astynomikosSelect.appendChild(astynomikosOption);
    });
  }
}
// call it to draw the select on page load
paintAstynomikosSelect();

const deleteBtn = document.querySelector("#astynomikos-delete");

deleteBtn.addEventListener("click", () => {
  const index = astynomikosSelect.value;

  if (index !== "placeholder") {
    // Remove from the local arrays
    const astynomikoiParts = allAstynomikoiParts();
    state.astynomikoi.splice(parseInt(index), 1);
    astynomikoiParts.splice(parseInt(index), 1);
    state.astynomikoiParts = astynomikoiParts;

    // Save the updated list back to localStorage
    const localStorageData = getData();
    saveData(localStorageData, {
      astynomikoi: state.astynomikoi,
      astynomikoiParts: astynomikoiParts,
    });

    // Re-draw the select menu so the name disappears
    paintAstynomikosSelect();
    resetAstynomikosFields();
    updateOfficerSaveLabel();

    displayNotification("Ο αστυνομικός διαγράφηκε.");
  } else {
    displayNotification("Παρακαλώ επιλέξτε έναν αστυνομικό πρώτα.", "error");
  }
});

//vehicle parser fields

const oxima = document.getElementById("oxima");
const clipboardOxima = document.querySelector(".clipboard-oxima");
const copyOximaBtn = document.querySelector(".copy-oxima");
const vehicleCard = document.getElementById("vehicle-card");

// Once a vehicle is read, the card shows its text instead of the paste field
function setVehicle(text) {
  state.vehicle = text;
  const { licensePlate, make, model } = parseVehicleInfo(text);
  const found = Boolean(licensePlate);
  oxima.value = found ? "" : text;
  oxima.classList.toggle("hidden", found);
  vehicleCard.classList.toggle("isFilled", found);
  document.getElementById("vehicle-filled").classList.toggle("hidden", !found);
  document.getElementById("vehicle-name").textContent = found
    ? cleanSpaces(`${licensePlate} ${make} ${model}`)
    : "";
  clipboardOxima.value = found ? formatVehicleInfo(text) : "";
  caseChanged();
  return found;
}
oxima.addEventListener("input", (e) => {
  const found = setVehicle(oxima.value);
  if (!found && /^insertFrom(Paste|Drop)/.test(e.inputType || "")) {
    displayNotification(
      "Δεν αναγνωρίστηκε όχημα. Αντιγράψτε ολόκληρη την καρτέλα από το POL.",
      "error",
    );
  }
});

copyOximaBtn.addEventListener("click", () => {
  copyToClipboard(clipboardOxima.value, copyOximaBtn);
});

document
  .getElementById("vehicle-clear")
  .addEventListener("click", () => setVehicle(""));

// dialog help functionality
const personDialog = document.getElementById("person-dialog");
const personClose = document.getElementById("person-close");

personClose.addEventListener("click", () => {
  personDialog.close();
});

//astynomikos help / modal

const astynomikosDialog = document.getElementById("astynomikos-dialog");
const astynomikosHelp = document.getElementById("astynomikos-help");
const astynomikosClose = document.getElementById("astynomikos-close");

astynomikosHelp.addEventListener("click", () => {
  astynomikosDialog.showModal();
});
astynomikosClose.addEventListener("click", () => {
  astynomikosDialog.close();
});

const vehicleDialog = document.getElementById("vehicle-dialog");
const vehicleHelp = document.getElementById("vehicle-help");
const vehicleClose = document.getElementById("vehicle-close");

vehicleHelp.addEventListener("click", () => {
  vehicleDialog.showModal();
});
vehicleClose.addEventListener("click", () => {
  vehicleDialog.close();
});
// general info button
const genikesDialog = document.getElementById("genikes-dialog");
const genikesHelp = document.getElementById("genikes-help");
const genikesClose = document.getElementById("genikes-close");

genikesHelp.addEventListener("click", () => {
  genikesDialog.showModal();
});
genikesClose.addEventListener("click", () => {
  genikesDialog.close();
});
// tour guide button / modal
initTourGuide();
//patch note button
const patchDialog = document.getElementById("patch-dialog");
const patchHelp = document.getElementById("patch-help");
const patchClose = document.getElementById("patch-close");

patchHelp.addEventListener("click", () => {
  patchDialog.showModal();
});
// docx import help button
const docxDialog = document.getElementById("docx-dialog");
const docxHelp = document.getElementById("docx-help");
const docxClose = document.getElementById("docx-close");

docxHelp.addEventListener("click", () => {
  docxDialog.showModal();
});
docxClose.addEventListener("click", () => {
  docxDialog.close();
});

const keywordsLink = document.getElementById("keywords-link");
const keywordsDialog = document.getElementById("keywords-dialog");
const keywordsClose = document.getElementById("keywords-close");

keywordsLink.addEventListener("click", (e) => {
  e.preventDefault();
  docxDialog.close();
  keywordsDialog.showModal();
});

keywordsClose.addEventListener("click", () => {
  keywordsDialog.close();
  docxDialog.showModal();
});

document
  .getElementById("download-martyra-sample")
  .addEventListener("click", () => {
    generateWord(ektheseis.martyraSample, {}, { surname: "ΔΕΙΓΜΑ" });
  });

document
  .getElementById("download-martyra-full")
  .addEventListener("click", () => {
    generateWord(ektheseis.martyra, {}, { surname: "ΔΕΙΓΜΑ" });
  });
patchClose.addEventListener("click", () => {
  patchDialog.close();
});

// a130 select menu
const a130SelectMenu = document.getElementById("n");
a130SelectMenu.addEventListener("change", () => {
  const changeDate = document.querySelector(".changeDate");
  if (a130SelectMenu.value > 3) {
    changeDate.classList.add("hidden");
  } else {
    changeDate.classList.remove("hidden");
  }
});

// ektheseis

// What the reports still miss: a pale stripe for each, and a note on the right. Only
// a missing data-person stops the report (still clickable, to show the error);
// without the others it downloads with their details left blank.
function renderStatus() {
  const { licensePlate } = parseVehicleInfo(state.vehicle || "");
  const ready = {
    victim: Boolean(state.victimData?.surname),
    suspect: Boolean(state.ypoptosData?.surname),
    suspects: katagrafiSuspects().length > 0,
    officer: !astynomikosMissing(),
    vehicle: Boolean(licensePlate),
  };
  document.querySelectorAll(".doc").forEach((button) => {
    const { person } = button.dataset;
    button.classList.toggle("needs-person", Boolean(person) && !ready[person]);
    button.querySelectorAll("[data-part]").forEach((stripe) => {
      stripe.classList.toggle("isMissing", !ready[stripe.dataset.part]);
    });
    const missing = docParts(button).filter((part) => !ready[part]);
    const names = missing.map((part) => CASE_PARTS[part]).join(", ");
    if (missing.length > 1) {
      // the stripes tell which; spelled out, they would squeeze the title
      button.dataset.missing = `λείπουν ${missing.length}`;
      button.title = `Λείπουν: ${names}`;
    } else {
      button.dataset.missing = names && `λείπει ${names}`;
      if (button.dataset.uses) button.removeAttribute("title");
    }
  });
  document.getElementById("traffic-vehicle").textContent = licensePlate
    ? `Με όχημα ${licensePlate}.`
    : "Χωρίς όχημα στον φάκελο, τα πεδία του βγαίνουν ως ***.";
}

// The people and the vehicle outlive a visit to another page or a reload, in
// sessionStorage: gone with the browser tab, never written to disk by the app.
// The clock is left out on purpose, so a reload still takes the current time.
const CASE_KEY = "vaxyp-case";

function readCase() {
  return {
    victims: state.victims,
    victim: people.victim.selected(),
    suspects: state.suspects,
    suspect: people.suspect.selected(),
    vehicle: state.vehicle,
  };
}

function loadCase({ victims, victim, suspects, suspect, vehicle }) {
  people.victim.load(victims, victim);
  people.suspect.load(suspects, suspect);
  setVehicle(vehicle || "");
}

// Every edit of the case file ends here
let people;
function caseChanged() {
  renderStatus();
  // the cards report their first, empty state while they are being built
  if (people) sessionStorage.setItem(CASE_KEY, JSON.stringify(readCase()));
}

people = setupPeople({
  state,
  data,
  onChange: caseChanged,
  openHelp: () => personDialog.showModal(),
});
{
  let saved = {};
  try {
    saved = JSON.parse(sessionStorage.getItem(CASE_KEY)) || {};
  } catch (error) {
    console.error("Could not read the saved case:", error);
  }
  loadCase(saved);
}

document.getElementById("new-case").addEventListener("click", () => {
  const previous = readCase();
  const { timePassed } = state;
  const previousToday = today;
  const done = [...document.querySelectorAll("[data-done]")].map((button) => [
    button,
    button.dataset.done,
  ]);
  loadCase({});
  resetClock();
  displayNotification("Ο φάκελος άδειασε για νέα υπόθεση.", "success", {
    label: "Αναίρεση",
    run: () => {
      loadCase(previous);
      today = previousToday;
      state.timePassed = timePassed;
      state.timeStart = formatTime(today, timePassed);
      done.forEach(([button, mark]) => (button.dataset.done = mark));
      refreshInitialText();
      renderStatus();
    },
  });
});

setupDocuments();

// One report at a time. The button handlers write the timestamps, the initial
// text and the grammar into the shared `state` before download() is ever
// reached, so a second click during a generation would both reuse the slot the
// clock still points at and rewrite the fields the in-flight document is
// reading. The click is swallowed in the capture phase, before any handler
// runs; preventDefault matters because the two submit buttons would otherwise
// still submit their form.
let downloadInFlight = false;

document.addEventListener(
  "click",
  (e) => {
    if (!downloadInFlight) return;
    // the case file would replace the person a running report is being filled
    // with; header links would leave the page and cut the download short
    if (!e.target.closest(".doc, .caseFile button, .top button, header a"))
      return;
    e.stopPropagation();
    e.preventDefault();
  },
  true,
);

// Shared by the report buttons: every report is written in the slot the clock
// currently points at, and only moves the clock on once it has been produced.
// That way whichever report is drafted first starts at the reference time, and
// a failed download does not eat a slot. Reports that carry no timestamp of
// their own pass advances: false, so they never push the clock.
// After the download the top text and status follow the new time, and the
// button gets a "✓ time" mark until ⟳
async function download(
  button,
  ekthesi,
  person,
  { timed = false, advances = timed, replacements = state } = {},
) {
  const time = state.timeStart;
  let ok = false;
  downloadInFlight = true;
  try {
    ok = await generateWord(ekthesi, replacements, person);
  } finally {
    downloadInFlight = false;
  }
  if (ok && advances) state.timePassed += data.xronosPeratosis * 2;
  reportAstynomikosPlaceholders(ok);
  refreshInitialText();
  renderStatus();
  if (ok) button.dataset.done = timed ? `✓ ${time}` : "✓";
  else if (!person?.surname) pointToCard(button.dataset.person);
}

// A report that failed for want of a person leads to the card that needs them
function pointToCard(role) {
  const card = document.getElementById(
    role === "victim" ? "victim-card" : "suspect-card",
  );
  card.scrollIntoView({ block: "nearest" });
  card.classList.remove("pointed");
  void card.offsetWidth; // restarts the highlight on a repeated click
  card.classList.add("pointed");
  card.querySelector(".paste:not(.hidden)")?.focus({ preventScroll: true });
}
// martyras button
const martyra = document.getElementById("martyra");

martyra.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAllGrammar(state);
  download(e.currentTarget, ektheseis.martyra, state.victimData, {
    timed: true,
  });
});
//martyra me dierminea button
const martyraDierm = document.getElementById("martyraDierm");
martyraDierm.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAllGrammar(state);
  download(e.currentTarget, ektheseis.martyraDierm, state.victimData, {
    timed: true,
  });
});
//martyra astyn button
const martyraAstynomikos = document.getElementById("martyra-astynomikos");
martyraAstynomikos.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAllGrammar(state);

  flagAstynomikosMissing();
  download(e.currentTarget, ektheseis.astynomikos, astynomikosAsPerson(), {
    timed: true,
  });
});

// martyraXorisOrko button
const martyraXoris = document.getElementById("martyraXoris");
martyraXoris.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAllGrammar(state);
  download(e.currentTarget, ektheseis.martyraXoris, state.victimData, {
    timed: true,
  });
});

//syllipsi button
const syllipsi = document.getElementById("syllipsi");
syllipsi.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  state.arrestTime = formatTime(today, state.timePassed - 5);
  applyAstynomikosShort();
  applyAllGrammar(state);

  download(e.currentTarget, ektheseis.syllipsi, state.ypoptosData, {
    timed: true,
  });
});
// anomoti button
const anomoti = document.getElementById("anomoti");
anomoti.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAllGrammar(state);
  download(e.currentTarget, ektheseis.anomoti, state.ypoptosData, {
    timed: true,
  });
});

// katigoroumenou button
const katigoroumenou = document.getElementById("katigoroumenou");
katigoroumenou.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAllGrammar(state);
  download(e.currentTarget, ektheseis.katigoroumenou, state.ypoptosData, {
    timed: true,
  });
});

// katigoroumenou me dierminea button
const katigoroumenouDierm = document.getElementById("katigoroumenouDierm");
katigoroumenouDierm.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  state.ypiresia = state.ypiresia?.toUpperCase();
  applyAllGrammar(state);
  download(e.currentTarget, ektheseis.katigoroumenouDierm, state.ypoptosData, {
    timed: true,
  });
});

//apodosi button
const apodosi = document.getElementById("apodosi");
apodosi.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAstynomikosShort();
  applyAllGrammar(state);

  download(e.currentTarget, ektheseis.apodosi, state.victimData, {
    timed: true,
  });
});
// katasxesi button
const katasxesi = document.getElementById("katasxesi");
katasxesi.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAstynomikosShort();
  applyAllGrammar(state);

  // the officer is the one handing the item over
  download(e.currentTarget, ektheseis.katasxesi, astynomikosAsPerson(), {
    timed: true,
  });
});

// gnostopoiisi button
const gnostopoiisi = document.getElementById("gnostopoiisi");
gnostopoiisi.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAllGrammar(state);

  download(e.currentTarget, ektheseis.gnostopoiisi, state.ypoptosData, {
    timed: true,
  });
});

// egxeirisis button  printEgxeirisis(initial, person)
const egxeirisis = document.getElementById("egxeirisis");
egxeirisis.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAllGrammar(state);
  download(e.currentTarget, ektheseis.egxeirisis, state.victimData, {
    timed: true,
  });
});

// gnostopoiisiNarkwtikwn button
const gnostopoiisiNarkwtikwn = document.getElementById(
  "gnostopoiisiNarkwtikwn",
);
gnostopoiisiNarkwtikwn.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAllGrammar(state);

  download(
    e.currentTarget,
    ektheseis.gnostopoiisiNarkwtikwn,
    state.ypoptosData,
    { timed: true },
  );
});

// praktikoZygisis button
const praktikoZygisis = document.getElementById("praktikoZygisis");
praktikoZygisis.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAllGrammar(state);
  download(e.currentTarget, ektheseis.praktikoZygisis, state.ypoptosData, {
    timed: true,
  });
});
// ypiresiako button
const ypiresiako = document.getElementById("ypiresiako");
ypiresiako.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  applySelectedOfficer();
  state.ypiresia = state.ypiresia.toUpperCase();
  state.dAstynomias = state.dAstynomias.toUpperCase();
  state.geniki = state.geniki.toUpperCase();
  // only this document uses the shortened person, so state keeps the full text
  download(e.currentTarget, ektheseis.ypiresiako, state.victimData, {
    timed: true,
    advances: false, // no timestamp inside, so it does not take up a slot
    replacements: { ...state, victim: shortenFormattedPerson(state.victim) },
  });
});
// ypefthini button
const ypefthini = document.getElementById("ypefthini");
ypefthini.addEventListener("click", (e) => {
  applyPerson(state.victimData);
  applySelectedOfficer();
  download(e.currentTarget, ektheseis.ypefthini, state.victimData);
});

// deltio drasti button
const ypoptoy = document.getElementById("ypoptoy");
ypoptoy.addEventListener("click", (e) => {
  applySelectedOfficer();
  applyPerson(state.ypoptosData);
  download(e.currentTarget, ektheseis.deltioYpoptou, state.ypoptosData);
});

//deltio feromenou button
const feromenou = document.getElementById("feromenou");
feromenou.addEventListener("click", (e) => {
  applySelectedOfficer();
  applyPerson(state.ypoptosData);
  state.timeStart = formatTime(today, state.timePassed);
  state.man = " ";
  state.woman = " ";
  state.sex == "Γυναίκα" ? (state.woman = "X") : (state.man = "X");
  state.isuYear = state.issueDate.split("-")[2] || "";
  state.issuingAuthority = state.issuingAuthority.toUpperCase();
  state.merosSyntaksisEkthesis = state.merosSyntaksisEkthesis.toUpperCase();
  state.ypiresia = state.ypiresia.toUpperCase();
  download(e.currentTarget, ektheseis.feromenou, state.ypoptosData, {
    timed: true,
    advances: false, // no timestamp inside, so it does not take up a slot
  });
});

// deltio diereynisis methis button
const deltioDiereynisis = document.getElementById("deltioDiereynisis");
deltioDiereynisis.addEventListener("click", (e) => {
  applySelectedOfficer();
  applyPerson(state.ypoptosData);
  // the form prints the patronymic inline, so it reads as Δημητρίου, not ΔΗΜΗΤΡΙΟΥ
  state.fatherNameGen = capitalize(state.fatherNameGen || "");
  state.timeStart = formatTime(today, state.timePassed);
  state.age = calculateAge(state.ypoptosData.birthDate, today);
  download(e.currentTarget, ektheseis.deltioDiereynisis, state.ypoptosData, {
    timed: true,
    advances: false, // standalone traffic form, not part of the report sequence
  });
});

// The drunk-driving bulletin lists the stored suspects. With none stored, a
// single-incident shift still gets one from the suspect currently filled in.
function katagrafiSuspects() {
  if (state.suspects.length) return state.suspects;
  return state.ypoptosData?.surname ? [{ data: state.ypoptosData }] : [];
}

// deltio katagrafis methis button (all stored suspects, numbered 1. 2. 3. ...)
const deltioKatagrafisMethis = document.getElementById(
  "deltioKatagrafisMethis",
);
deltioKatagrafisMethis.addEventListener("click", (e) => {
  const suspects = katagrafiSuspects();
  if (!suspects.length) {
    displayNotification(
      "Δεν υπάρχει δράστης στον φάκελο.",
      "error",
    );
    pointToCard("suspect");
    return;
  }
  applySelectedOfficer();
  applyAllGrammar(state);
  // does not advance the clock, but reports the slot it currently points at
  state.timeStart = formatTime(today, state.timePassed);
  state.suspectsCount = suspects.length;
  state.suspectsList = formatSuspectsForKatagrafi(suspects);
  download(
    e.currentTarget,
    ektheseis.deltioKatagrafisMethis,
    suspects[0].data,
    { advances: false }, // standalone shift bulletin, not part of the report sequence
  );
});

// Fields shared by the drunk-driving reports: both investigators in nominative
// and genitive, the place article, and the vehicle split into its parts. A
// vehicle field left empty prints *** so it stands out in the document.
function applyTrafficFields() {
  applySelectedOfficer();
  const a = getOfficerParts(state, anakritikosSelect.selectedIndex);
  const b = getOfficerParts(state, bAnakritikosSelect.selectedIndex);
  state.anakritikosGen = joinRankName(a.rankGen, a.nameGen);
  state.anakritikosB = joinRankName(b.rankNom, b.nameNom);
  state.anakritikosBGen = joinRankName(b.rankGen, b.nameGen);
  state.arthroTopou = state.arthro ? capitalize(state.arthro) : "Στην";

  const v = parseVehicleInfo(state.vehicle || "");
  const orStars = (text) => cleanSpaces(text) || "***";
  state.plate = orStars(v.licensePlate);
  state.vehicleUse = orStars(v.formattedUsage);
  state.vehicleMake = orStars(`${v.make} ${v.model}`);
  state.vehicleColor = orStars(v.color);
  state.ownerName = orStars(
    v.ownerSurname &&
      `${v.ownerSurname} ${capitalize(v.ownerFirstName)} του ${capitalize(
        toGenitiveMale(v.ownerFatherName),
      )}`,
  );
  state.ownerNameGen = orStars(v.ownerSurname && ownerGenitive(v));
  // "Ιδιοκτήτης ... είναι ο/η", following the gender ownerGenitive picked
  state.ownerO = ownerGenitive(v).startsWith("της") ? "η" : "ο";
  state.ownerAddress = orStars(
    v.ownerCity &&
      `${capitalize(v.ownerCity)}, οδός ${capitalize(v.ownerStreet)}`,
  );
  applyAllGrammar(state);
}

// ekthesi prosdiorismou alkoolis button
const prosdiorismosAlkoolis = document.getElementById("prosdiorismosAlkoolis");
prosdiorismosAlkoolis.addEventListener("click", (e) => {
  applyTrafficFields();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  download(e.currentTarget, ektheseis.prosdiorismosAlkoolis, state.ypoptosData, {
    timed: true,
  });
});

// ekthesi syllipsis epautoforo button, written by the arresting A investigator
const syllipsiAutoforo = document.getElementById("syllipsiAutoforo");
syllipsiAutoforo.addEventListener("click", (e) => {
  applyTrafficFields();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  download(e.currentTarget, ektheseis.syllipsiAutoforo, state.ypoptosData, {
    timed: true,
  });
});

// ekthesi akinitopoiisis button; the release part stays blank for later
const akinitopoiisi = document.getElementById("akinitopoiisi");
akinitopoiisi.addEventListener("click", (e) => {
  applyTrafficFields();
  state.timeStart = formatTime(today, state.timePassed);
  download(e.currentTarget, ektheseis.akinitopoiisi, state.ypoptosData, {
    timed: true,
    advances: false, // a single moment, not a drafting slot
  });
});

// pliroforiako D-33 button, handed to the arrested suspect
const pliroforiakoD33 = document.getElementById("pliroforiakoD33");
pliroforiakoD33.addEventListener("click", (e) => {
  applyTrafficFields();
  state.timeStart = formatTime(today, state.timePassed);
  download(e.currentTarget, ektheseis.pliroforiakoD33, state.ypoptosData, {
    timed: true,
    advances: false, // receipt of a form, not a drafting slot
  });
});

// aitisi iatrikis vevaiosis button, for the victim injured in the accident
const iatrikiVevaiosi = document.getElementById("iatrikiVevaiosi");
iatrikiVevaiosi.addEventListener("click", (e) => {
  applyTrafficFields();
  applyPerson(state.victimData);
  state.fatherNameGen = capitalize(state.fatherNameGen || "");
  download(e.currentTarget, ektheseis.iatrikiVevaiosi, state.victimData);
});

/// ENDOOIKOGENIAKI

//martyra astyn endo button
const martyraEndooik = document.getElementById("martyra-endooik");
martyraEndooik.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.endoTimeStart = state.timeStart;
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAllGrammar(state);
  download(e.currentTarget, ektheseis.astynomikosEndooik, state.victimData, {
    timed: true,
  });
});
// thyma endooik button
const thymaEndooik = document.getElementById("thyma-endooik");
thymaEndooik.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.autoforoTimeStart = state.timeStart;
  state.endoStartTime = state.timeStart;
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAllGrammar(state);
  download(e.currentTarget, ektheseis.martyraXorisEndooik, state.victimData, {
    timed: true,
  });
});

// drastis -apologia -katigoroumenos endooik button
const drastisEndooik = document.getElementById("drastis-endooik");
drastisEndooik.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAllGrammar(state);
  download(
    e.currentTarget,
    ektheseis.katigoroumenouEndooik,
    state.ypoptosData,
    { timed: true },
  );
});
// iatrodikastiki button
const iatrodikastiki = document.getElementById("iatrodikastiki-endooik");
iatrodikastiki.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applySelectedOfficer();
  state.ypiresia = state.ypiresia.toUpperCase();
  applyAllGrammar(state);
  download(e.currentTarget, ektheseis.iatrodikastiki, state.ypoptosData, {
    timed: true,
  });
});
// Panic Button choice: picks its document, and ΒΑΣ reports it too
function readPanicChoice() {
  state.panicButton = document.querySelector(
    'input[name="panic"]:checked',
  ).value;
}
document
  .querySelectorAll('input[name="panic"]')
  .forEach((radio) => radio.addEventListener("change", readPanicChoice));
readPanicChoice();

const panicBtn = document.getElementById("panicBtn");
panicBtn.addEventListener("click", (e) => {
  state.ypiresia = state.ypiresia.toUpperCase();
  state.timeStart = formatTime(today, state.timePassed);
  readPanicChoice();
  applyAllGrammar(state);

  const ekthesi = state.panicButton
    ? ektheseis.panicButtonNo
    : ektheseis.panicButtonYes;
  download(e.currentTarget, ekthesi, state.victimData, { timed: true });
});
//domi button
const domi = document.getElementById("domi");
domi.addEventListener("click", (e) => {
  applyAllGrammar(state);

  download(e.currentTarget, ektheseis.domi, state.victimData);
});

//afairesi button
const afairesi = document.getElementById("afairesi");
afairesi.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);

  applyAllGrammar(state);

  download(e.currentTarget, ektheseis.afairesi, state.ypoptosData, {
    timed: true,
  });
});
// katasxesiEndo button
const katasxesiEndo = document.getElementById("katasxesiEndo");
katasxesiEndo.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  applyAstynomikosShort();
  applyAllGrammar(state);

  download(e.currentTarget, ektheseis.katasxesiEndo, state.ypoptosData, {
    timed: true,
  });
});

//syllipsi button
const syllipsiEndo = document.getElementById("syllipsiEndo");
syllipsiEndo.addEventListener("click", (e) => {
  state.initial = constructInitialText();
  state.timeStart = formatTime(today, state.timePassed);
  state.timeEnd = formatTime(today, data.xronosPeratosis + state.timePassed);
  state.arrestTime = formatTime(today, state.timePassed - 5);
  applyAstynomikosShort();
  applyAllGrammar(state);

  download(e.currentTarget, ektheseis.syllipsiEndo, state.ypoptosData, {
    timed: true,
  });
});

// deltio drasti Endo button
const ypoptoyEndo = document.getElementById("ypoptoyEndo");
ypoptoyEndo.addEventListener("click", (e) => {
  applySelectedOfficer();
  applyPerson(state.ypoptosData);
  download(e.currentTarget, ektheseis.deltioYpoptouEndo, state.ypoptosData);
});
//ypovlitiki button
const ypovoliEndo = document.getElementById("ypovoliEndo");
ypovoliEndo.addEventListener("click", (e) => {
  applyPerson(state.victimData);
  state.nextDay = getNextDay(state.formattedDate);

  if (
    document.querySelector('input[name="autoforo"]:checked').value == "true"
  ) {
    state.autoforo = `Γίνεται μνεία ότι δράστης αναζητήθηκε στα όρια του αυτοφώρου μέχρι και την 23.59 ώρα της ${state.nextDay} με αρνητικό αποτέλεσμα.`;
  } else {
    state.autoforo =
      "Δράστης δεν αναζητήθηκε στα όρια του αυτοφώρου διότι έχει παρέλθει η προθεσμία αυτού.";
  }
  state.dioksi = document.querySelector('input[name="dioksi"]:checked').value;
  state.iatrodik = document.querySelector(
    'input[name="iatrodik"]:checked',
  ).value;
  state.oplo = document.querySelector('input[name="oplo"]:checked').value;
  state.ypotropos = document.querySelector(
    'input[name="ypotropos"]:checked',
  ).value;
  applySelectedOfficer();
  state.ypiresia = state.ypiresia?.toUpperCase();
  state.eisaggeleiaProtodikon = state.eisaggeleiaProtodikon.toUpperCase();
  applyAllGrammar(state);

  download(e.currentTarget, ektheseis.ypovoliEndo, state.victimData);
});
//ypovlitiki button
const apostoliEndo = document.getElementById("apostoliEndo");
apostoliEndo.addEventListener("click", (e) => {
  applyPerson(state.victimData);
  state.nextDay = getNextDay(state.formattedDate);

  if (
    document.querySelector('input[name="autoforo"]:checked').value == "true"
  ) {
    state.autoforo = `Γίνεται μνεία ότι δράστης αναζητήθηκε στα όρια του αυτοφώρου μέχρι και την 23.59 ώρα της ${state.nextDay} με αρνητικό αποτέλεσμα.`;
  } else {
    state.autoforo =
      "Δράστης δεν αναζητήθηκε στα όρια του αυτοφώρου διότι έχει παρέλθει η προθεσμία αυτού.";
  }
  state.dioksi = document.querySelector('input[name="dioksi"]:checked').value;
  state.iatrodik = document.querySelector(
    'input[name="iatrodik"]:checked',
  ).value;
  state.oplo = document.querySelector('input[name="oplo"]:checked').value;
  state.ypotropos = document.querySelector(
    'input[name="ypotropos"]:checked',
  ).value;
  applySelectedOfficer();
  state.ypiresia = state.ypiresia?.toUpperCase();
  state.eisaggeleiaProtodikon = state.eisaggeleiaProtodikon.toUpperCase();
  applyAllGrammar(state);

  download(e.currentTarget, ektheseis.apostoliEndo, state.victimData);
});

// Γ.Ε.Ε. button
const simansi = document.getElementById("simansi");
simansi.addEventListener("click", (e) => {
  applySelectedOfficer();
  applyPerson(state.ypoptosData);
  applyAllGrammar(state);
  download(e.currentTarget, ektheseis.simansi, state.ypoptosData);
});

// ΒΑΣ button
const vasEndo = document.getElementById("vasEndo");
vasEndo.addEventListener("click", (e) => {
  state.nextDay = getNextDay(state.formattedDate);

  state.dioksi = document.querySelector('input[name="dioksi"]:checked').value;
  state.iatrodik = document.querySelector(
    'input[name="iatrodik"]:checked',
  ).value;
  state.oplo = document.querySelector('input[name="oplo"]:checked').value;
  state.ypotropos = document.querySelector(
    'input[name="ypotropos"]:checked',
  ).value;
  applyAllGrammar(state);

  download(e.currentTarget, ektheseis.vasEndo, state.ypoptosData);
});

// new IDs btn
const a130 = document.getElementById("a130");
a130.addEventListener("click", (e) => {
  applyPerson(state.victimData);
  state.n = document.getElementById("n").value;
  state.newId = document.getElementById("newId").value;
  state.newIdAppDate = document.getElementById("newIdAppDate").value;
  applySelectedOfficer();
  state.ypiresia = state.ypiresia?.toUpperCase();
  state.issuingAuthority = state.issuingAuthority?.toUpperCase();
  download(e.currentTarget, ektheseis.a130, state.victimData);
});

// ypefthiniDAT button
const ypefthiniDAT = document.getElementById("ypefthiniDAT");

ypefthiniDAT.addEventListener("click", (e) => {
  applyPerson(state.victimData);
  state.idNumber1 = state.idNumber;
  download(e.currentTarget, ektheseis.ypefthiniDAT, state.victimData);
});

//form validations
const newidData = document.getElementById("newId");
newidData.addEventListener("input", () => {
  newidData.classList.remove("error");
  if (newidData.value === "") {
    newidData.classList.add("error");
  }
});

document
  .getElementById("docx-file-input")
  .addEventListener("change", handleDocxUpload);

//PATCH NOTES EFFECT
// Which entries the user has not read yet. Each entry carries a sortable
// data-date, so nothing here depends on the Greek heading or on the entries
// staying in order. The date of the newest entry is stored once the dialog is
// closed, and everything after it counts as unread. A fresh install has
// nothing stored, so there the last two weeks count as unread instead -
// otherwise a first run would flag the whole history.
const PATCH_SEEN_KEY = "patchSeen";
const patchEntries = Array.from(
  document.querySelectorAll("#patch-dialog [data-date]"),
);
const patchDates = patchEntries.map((entry) => entry.dataset.date);
const newestPatch = patchDates.slice().sort().pop();
const lastSeenPatch = localStorage.getItem(PATCH_SEEN_KEY);
const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000)
  .toISOString()
  .slice(0, 10);
const unseenPatch = (date) =>
  lastSeenPatch ? date > lastSeenPatch : date > twoWeeksAgo;

const unseenEntries = patchEntries.filter((entry) =>
  unseenPatch(entry.dataset.date),
);
unseenEntries.forEach((entry) => entry.classList.add("patch-unseen"));

// An unread entry buried in the archive is worth opening it for
const patchArchive = document.getElementById("patch-archive");
if (patchArchive && unseenEntries.some((entry) => patchArchive.contains(entry)))
  patchArchive.open = true;

if (unseenEntries.length) {
  // the help button, and the item inside its menu
  const whatsNewBtns = [helpMenuToggle, document.getElementById("patch-help")];
  whatsNewBtns.forEach((btn) => btn.classList.add("glow-new"));

  // Remove animation after 15 seconds
  setTimeout(() => {
    whatsNewBtns.forEach((btn) => btn.classList.remove("glow-new"));
  }, 15000);
}

// Reading the notes marks them read, however the dialog was dismissed
patchDialog.addEventListener("close", () => {
  if (newestPatch) localStorage.setItem(PATCH_SEEN_KEY, newestPatch);
});
