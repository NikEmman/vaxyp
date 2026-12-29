// The victim and suspect cards of the case file. Both work the same way: paste
// the record from POL (or fill in the form), get the formatted text, and add
// more people if the case has them. Everyone added stays on the card and the
// documents take whoever is selected.
//
// The documents read four things from the shared state for each role: the text
// and the fields of the selected person, and the list of everyone. sync() is
// the only place that writes them.
import {
  extractPersonInfo,
  formatFormData,
  formatIdInfo,
} from "./formatters.js";
import { copyToClipboard, displayNotification } from "./wordGenerators.js";

const ROLES = {
  victim: {
    title: "Παθών",
    text: "victim",
    fields: "victimData",
    list: "victims",
    suffix: "",
    paste: "Επικολλήστε εδώ τον παθόντα από το POL",
    another: "Προσθήκη παθόντα",
    removed: "Ο παθών αφαιρέθηκε.",
  },
  suspect: {
    title: "Δράστης",
    text: "suspect",
    fields: "ypoptosData",
    list: "suspects",
    suffix: "-ypoptos",
    paste: "Επικολλήστε εδώ τον δράστη από το POL",
    another: "Προσθήκη δράστη",
    removed: "Ο δράστης αφαιρέθηκε.",
  },
};

const FORM_FIELDS = [
  { name: "surname", label: "Επίθετο", placeholder: "Doe" },
  { name: "firstName", label: "Όνομα", placeholder: "John" },
  { name: "fatherName", label: "Πατρώνυμο", placeholder: "Robert" },
  { name: "motherName", label: "Μητρώνυμο", placeholder: "Anna" },
  { name: "sex", label: "Φύλο", options: ["Άντρας", "Γυναίκα"] },
  { name: "nationality", label: "Υπήκοος", placeholder: "Ζουαζηλάνδης" },
  { name: "birthDate", label: "Ημερ/νία γέννησης", type: "date" },
  { name: "birthPlace", label: "Τόπος γέννησης", placeholder: "London" },
  {
    name: "docuType",
    label: "Έγγραφο ταυτ/σης",
    placeholder: "Διαβατήριο ή Άδεια Παραμονής",
  },
  { name: "idNumber", label: "Αριθμός εγγράφου", placeholder: "AA123456789" },
  { name: "issueDate", label: "Ημερ/νία έκδοσης", type: "date" },
  {
    name: "issuingAuthority",
    label: "Αρχή έκδοσης",
    placeholder: "Αρχές Ζουαζηλάνδης",
  },
  { name: "street", label: "Οδός κατοικίας", placeholder: "Αριστοτέλους" },
  { name: "streetNumber", label: "Αριθμός", placeholder: "48" },
  { name: "area", label: "Πόλη κατοικίας", placeholder: "Αλεξανδρούπολη" },
  { name: "phoneNumber", label: "Τηλέφωνο", placeholder: "25314 40177" },
  {
    name: "email",
    label: "Email",
    type: "email",
    placeholder: "johnDoe45@gmail.com",
  },
];

const formField = ({ name, label, type = "text", placeholder = "", options }, suffix) => {
  const id = name + suffix;
  const control = options
    ? `<select id="${id}" name="${name}">${options
        .map((o) => `<option value="${o}">${o}</option>`)
        .join("")}</select>`
    : `<input type="${type}" id="${id}" name="${name}" placeholder="${placeholder}" />`;
  return `<div class="field"><label for="${id}">${label}</label>${control}</div>`;
};

const cardMarkup = (role, { title, suffix, paste, another }) => `
  <div class="cardHead">
    <h2>${title}</h2>
    <button class="iconBtn" data-el="help" title="Βοήθεια" aria-label="Βοήθεια για την καταχώρηση ατόμου">?</button>
  </div>
  <div class="chips hidden" data-el="chips" role="group" aria-label="${title}: επιλογή ατόμου"></div>
  <div data-el="entry">
    <div class="segmented" role="radiogroup" aria-label="Τρόπος καταχώρησης">
      <input type="radio" id="${role}-pol" name="${role}-mode" value="pol" checked />
      <label for="${role}-pol">Από POL</label>
      <input type="radio" id="${role}-manual" name="${role}-mode" value="manual" />
      <label for="${role}-manual">Χειροκίνητα</label>
    </div>
    <textarea id="taytotita${suffix}" class="paste" rows="3" data-el="paste"
      placeholder="${paste} (Ctrl+V)" aria-label="${paste}"></textarea>
    <p class="pasteError hidden" data-el="error" role="alert"></p>
    <form id="dataForm${suffix}" class="personForm hidden" data-el="form">
      ${FORM_FIELDS.map((field) => formField(field, suffix)).join("")}
      <div class="cardActions">
        <button type="submit">Καταχώρηση</button>
        <button type="button" class="linkBtn hidden" data-el="cancel">Άκυρο</button>
      </div>
    </form>
  </div>
  <div class="cardFilled hidden" data-el="filled">
    <p class="personName" data-el="name"></p>
    <p class="personMeta" data-el="meta"></p>
    <textarea class="clipboard-id${suffix} paper" rows="6" data-el="text"
      aria-label="${title}: κείμενο για τα έγγραφα"
      title="Διορθώστε ελεύθερα: όπως το αφήσετε περνάει στα έγγραφα"></textarea>
    <div class="cardActions">
      <button class="btn-secondary" data-el="copy">Αντιγραφή</button>
      <button class="btn-secondary" data-el="edit">Διόρθωση πεδίων</button>
      <button class="btn-secondary" data-el="add" id="add-${role}" title="Κρατά το άτομο στον φάκελο και ανοίγει κενή καταχώρηση">${another}</button>
      <button class="linkBtn danger" data-el="remove">Αφαίρεση</button>
    </div>
  </div>`;

// DD-MM-YYYY, as people are stored, to what <input type="date"> takes
const toDateInput = (value) => {
  const [day, month, year] = (value || "").split("-");
  return year ? `${year}-${month}-${day}` : "";
};

function setupCard(role, { state, data, onChange, openHelp }) {
  const config = ROLES[role];
  const card = document.getElementById(`${role}-card`);
  card.innerHTML = cardMarkup(role, config);
  const el = Object.fromEntries(
    [...card.querySelectorAll("[data-el]")].map((node) => [
      node.dataset.el,
      node,
    ]),
  );
  const modes = [...card.querySelectorAll(`[name="${role}-mode"]`)];

  const people = () => state[config.list];
  let selected = -1; // -1: nobody, the card shows the empty entry
  let editing = false; // correcting the fields of the selected person

  function sync() {
    const person = people()[selected];
    state[config.text] = person?.string || "";
    state[config.fields] = person?.data || {};
    onChange();
  }

  function setMode(mode) {
    modes.forEach((radio) => (radio.checked = radio.value === mode));
    el.paste.classList.toggle("hidden", mode === "manual");
    el.form.classList.toggle("hidden", mode !== "manual");
    showError("");
  }

  function showError(message) {
    el.error.textContent = message;
    el.error.classList.toggle("hidden", !message);
  }

  function render() {
    const person = people()[selected];
    const showEntry = !person || editing;
    el.entry.classList.toggle("hidden", !showEntry);
    el.filled.classList.toggle("hidden", showEntry);
    el.cancel.classList.toggle("hidden", !editing);
    card.querySelector(".segmented").classList.toggle("hidden", editing);
    card.classList.toggle("isFilled", !showEntry);

    // one chip per person, once there is something to choose between
    el.chips.replaceChildren(
      ...people().map((entry, index) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip";
        chip.textContent =
          `${entry.data.surname} ${(entry.data.firstName || "").charAt(0)}`.trim();
        chip.setAttribute("aria-pressed", String(index === selected));
        chip.addEventListener("click", () => select(index));
        return chip;
      }),
    );
    const choices = people().length + (person ? 0 : 1);
    el.chips.classList.toggle("hidden", choices < 2);

    if (!person) return;
    const { surname, firstName, birthDate, idNumber } = person.data;
    el.name.textContent = `${surname} ${firstName || ""}`.trim();
    el.meta.textContent = [
      birthDate && `γεν. ${birthDate}`,
      idNumber && `αρ. εγγράφου ${idNumber}`,
    ]
      .filter(Boolean)
      .join(", ");
    el.meta.classList.toggle("hidden", !el.meta.textContent);
    el.text.value = person.string;
    // a pasted record has more fields than the form, so only people who came
    // from the form go back to it
    el.edit.classList.toggle("hidden", !person.manual);
  }

  function select(index) {
    selected = index;
    editing = false;
    render();
    sync();
  }

  function add(person) {
    people().push(person);
    el.paste.value = "";
    el.form.reset();
    select(people().length - 1);
  }

  function parsePaste() {
    const input = el.paste.value;
    if (!input.trim()) {
      showError("");
      return;
    }
    // a vehicle record names its owner, who would pass for a person here
    if (input.includes("Αρ.Κυκλοφ")) {
      showError("Αυτά είναι στοιχεία οχήματος. Επικολλήστε τα στην κάρτα «Όχημα».");
      return;
    }
    // formatIdInfo leaves the fields it read on the state; it throws on a
    // record cut in the middle
    let string = "";
    let fields = {};
    try {
      string = formatIdInfo(input, data, state, role === "suspect");
      fields = state[config.fields];
    } catch (error) {
      console.error("Error parsing person:", error);
    }
    if (!fields.surname) {
      sync();
      showError(
        "Δεν αναγνωρίστηκε άτομο. Αντιγράψτε ολόκληρη την καρτέλα από το POL, ή επιλέξτε «Χειροκίνητα».",
      );
      return;
    }
    showError("");
    add({ string, data: fields });
  }

  el.help.addEventListener("click", openHelp);
  modes.forEach((radio) =>
    radio.addEventListener("change", () => setMode(radio.value)),
  );

  // Pasted or dropped text is parsed at once, typed text when the field is left
  el.paste.addEventListener("input", (e) => {
    if (/^insertFrom(Paste|Drop)/.test(e.inputType || "")) parsePaste();
  });
  el.paste.addEventListener("change", parsePaste);

  el.form.addEventListener("submit", (e) => {
    e.preventDefault();
    const fields = extractPersonInfo(el.form.id);
    if (!fields.surname) {
      displayNotification("Συμπληρώστε τουλάχιστον το επίθετο.", "error");
      return;
    }
    const person = {
      string: formatFormData(fields, data),
      data: fields,
      manual: true,
    };
    if (editing) {
      people()[selected] = person;
      el.form.reset();
      setMode("pol");
      select(selected);
    } else {
      add(person);
      setMode("pol");
    }
  });
  el.cancel.addEventListener("click", () => {
    el.form.reset();
    setMode("pol");
    select(selected);
  });

  el.text.addEventListener("input", () => {
    people()[selected].string = el.text.value;
    sync();
  });
  el.copy.addEventListener("click", () =>
    copyToClipboard(state[config.text], el.copy),
  );
  el.edit.addEventListener("click", () => {
    const fields = people()[selected].data;
    FORM_FIELDS.forEach(({ name, type }) => {
      // the person's own email is stored apart from the station's
      const value = fields[name === "email" ? "personEmail" : name] || "";
      el.form.elements[name].value = type === "date" ? toDateInput(value) : value;
    });
    editing = true;
    setMode("manual");
    render();
  });
  el.add.addEventListener("click", () => {
    select(-1);
    el.paste.focus();
  });
  el.remove.addEventListener("click", () => {
    const [removed] = people().splice(selected, 1);
    const index = selected;
    select(Math.min(index, people().length - 1));
    displayNotification(config.removed, "success", {
      label: "Αναίρεση",
      run: () => {
        people().splice(index, 0, removed);
        select(index);
      },
    });
  });

  return {
    selected: () => selected,
    // replaces everyone on the card, e.g. for a new case or its undo
    load(list = [], index = -1) {
      state[config.list] = list;
      el.paste.value = "";
      el.form.reset();
      setMode("pol");
      select(index < list.length ? index : list.length - 1);
    },
  };
}

export function setupPeople(options) {
  return {
    victim: setupCard("victim", options),
    suspect: setupCard("suspect", options),
  };
}
