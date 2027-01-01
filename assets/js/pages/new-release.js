/* Sailboat — new release wizard (also used to edit a draft: new/?id=...) */
(async function () {
  "use strict";
  const CFG = window.SAILBOAT;
  await SB.init();
  const user = SB.requireAuth();
  if (!user) return;
  UI.init({ dash: "new" });

  const $ = function (id) { return document.getElementById(id); };
  const main = $("main");
  const params = new URLSearchParams(location.search);
  const editId = params.get("id");

  const STEPS = [
    { label: "Track", heading: "Name your track", desc: "Add the main track title. If this release has more than one track, add the others here too." },
    { label: "Audio & cover", heading: "Add your audio and cover art", desc: "Drop in your master and artwork. WAV becomes FLAC, the cover becomes WebP, and both upload to private storage when you save." },
    { label: "Details", heading: "Release date, lyrics and codes", desc: "Set the release date, add lyrics and legal lines. Leave UPC and ISRC empty and we generate them for you." },
    { label: "Stores", heading: "Choose where to deliver", desc: "Every plan reaches all 150+ stores. Pick the ones you want for this release." },
    { label: "Splits", heading: "Split the royalties", desc: "Add collaborators and their percentage. Shares must add up to 100%." },
    { label: "Review", heading: "Check everything before you submit", desc: "One last look. You can go back to any step and fix things." }
  ];

  const plan = SB.planFor(user);
  const limits = SB.planLimits(plan);
  let mode = "edit";
  let draft = null;
  let step = 0;
  let splits = [];
  let extraTracks = [];
  let lastArtist = "";
  let touchedLabel = false;
  let touchedCopyright = false;
  let labelDefault = "";
  let copyrightDefault = "";

  function defaultRelease() {
    const year = new Date().getFullYear();
    return {
      id: "", userId: user.id, artist: user.name, title: "", featuring: "", genre: "",
      releaseDate: SB.addDays(21), status: "draft", explicit: false,
      tracks: [],
      labelLine: "℗ " + year + " " + SB.planLabelName(plan, user.name), copyrightLine: "© " + year + " " + user.name + ". All rights reserved.",
      audioName: "", audioSize: 0, coverDataUrl: "", cover: SB.randomCover(),
      upc: "", isrc: "", lyrics: "", stores: CFG.stores.map(function (s) { return s.name; }),
      splits: [{ name: user.name, role: "Primary artist", percent: 100 }],
      createdAt: new Date().toISOString(), submittedAt: "", liveAt: "", takenDownAt: ""
    };
  }

  function defaultLabelFor(artist) { return "℗ " + new Date().getFullYear() + " " + SB.planLabelName(plan, artist || "Artist"); }
  function labelOK(line) {
    return new RegExp("(^|[^A-Za-z])" + plan.labelName + "($|[^A-Za-z])").test(String(line || ""));
  }
  function defaultCopyrightFor(artist) { return "© " + new Date().getFullYear() + " " + (artist || "Artist") + ". All rights reserved."; }

  function featNames() {
    return $("f-featuring").value.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function fmtPct(n) { return String(Math.round(Number(n) * 100) / 100); }
  function splitSum() {
    return Math.round(splits.reduce(function (a, s) { return a + (Number(s.percent) || 0); }, 0) * 100) / 100;
  }
  function setErr(id, msg) { const el = $(id); if (el) el.textContent = msg || ""; }
  function shakeStep() {
    const panel = document.querySelector(".wiz-panel");
    if (!panel) return;
    panel.classList.remove("shake");
    void panel.offsetWidth;
    panel.classList.add("shake");
  }

  /* --------------------------------- init ---------------------------------- */

  function init() {
    if (editId) {
      const existing = SB.getRelease(editId);
      if (!existing || existing.userId !== user.id) {
        UI.toast("Release not found.", "error");
        location.replace("../releases/");
        return;
      }
      if (existing.status !== "draft" && existing.status !== "changes_requested") {
        location.replace("../release/?id=" + encodeURIComponent(existing.id));
        return;
      }
      mode = "edit";
      draft = JSON.parse(JSON.stringify(existing));
      draft.stores = draft.stores || [];
    } else {
      mode = "new";
      draft = defaultRelease();
    }

    splits = (draft.splits && draft.splits.length)
      ? draft.splits.map(function (s) { return { name: s.name || "", role: s.role || "Collaborator", percent: Number(s.percent) || 0 }; })
      : [{ name: draft.artist, role: "Primary artist", percent: 100 }];

    // Splits handed over from the split calculator
    if (mode === "new") {
      try {
        const raw = sessionStorage.getItem("sailboat.v1.pendingSplits");
        if (raw) {
          const pending = JSON.parse(raw);
          if (Array.isArray(pending) && pending.length && Math.abs(pending.reduce(function (a, s) { return a + Number(s.percent || 0); }, 0) - 100) < 0.01) {
            splits = pending.map(function (s) { return { name: String(s.name || ""), role: String(s.role || "Collaborator"), percent: Number(s.percent) || 0 }; });
            // The wizard always shows the primary artist row with the release artist name
            if (splits[0] && splits[0].role === "Primary artist" && (!splits[0].name.trim() || splits[0].name.trim().toLowerCase() === "artist")) {
              splits[0].name = draft.artist || user.name;
            }
            UI.toast("Splits loaded from the calculator.");
          }
          sessionStorage.removeItem("sailboat.v1.pendingSplits");
        }
      } catch (e) { /* ignore */ }
    }

    // Free and Basic do not include royalty splits: one artist keeps 100%.
    if (!plan.splits) {
      splits = [{ name: draft.artist || user.name, role: "Primary artist", percent: 100 }];
    }
    extraTracks = (draft.tracks && draft.tracks.length > 1) ? draft.tracks.slice(1) : [];

    document.title = (mode === "edit" ? "Edit Draft — Sailboat" : "New Release — Sailboat");
    const resubmit = draft.status === "changes_requested";
    $("wiz-title").textContent = mode === "edit" ? (resubmit ? "Edit release" : "Edit draft") : "Create a release";
    $("wiz-sub").textContent = mode === "edit"
      ? "Update your release, then save your changes or submit it for review."
      : "Six short steps: track, audio and cover, details, stores, splits, review. Save a draft at any time.";
    $("wiz-notice").innerHTML = resubmit && draft.reviewNote
      ? UI.note("<strong>Changes requested by the sailboat team.</strong> " + UI.esc(draft.reviewNote) + " Fix the details below and submit the release for review again.", "Review", false)
      : "";

    $("f-genre").innerHTML = '<option value="">Choose a genre</option>' + CFG.genres.map(function (g) {
      return '<option value="' + UI.esc(g) + '">' + UI.esc(g) + "</option>";
    }).join("");

    // Plan rules for this account, shown above the wizard.
    $("wiz-plan").innerHTML = SB.planSummary(plan).map(function (t, i) {
      return "<span" + (i === 0 ? ' class="pc-lead"' : "") + ">" + UI.esc(t) + "</span>";
    }).join("");

    const minDate = SB.earliestReleaseDate(plan);
    $("f-date").min = minDate;
    $("date-hint").textContent = "Pick a date from " + UI.fmtDate(minDate) + " onward. The " + plan.name + " plan needs at least " + limits.leadDays + " days between submitting a release and its release date.";

    // Label line: Free and Basic always use the fixed "Sailboat" label name.
    if (!plan.customLabel) {
      $("f-label").readOnly = true;
      $("f-label").classList.add("is-locked");
      $("label-hint").textContent = "The " + plan.name + " plan releases under the fixed “" + plan.labelName + "” label name. It cannot be changed here.";
    } else {
      $("label-hint").textContent = "Shown on stores as the label line. Use your own label name, or your artist name.";
    }

    // Splits: not included on Free and Basic.
    if (!plan.splits) {
      const splitHint = document.querySelector('[data-step="4"] > .hint');
      if (splitHint) splitHint.hidden = true;
      $("splits-lock").hidden = false;
      $("splits-lock").innerHTML = "<strong>Royalty splits are not included in the " + UI.esc(plan.name) + " plan.</strong> The artist keeps 100% of the royalties for this release. <a class=\"link\" href=\"" + UI.url("plans/") + "\">Compare plans</a> to add collaborators on Artist or higher.";
    }

    $("store-checks").innerHTML = CFG.stores.map(function (s) {
      const on = draft.stores.indexOf(s.name) !== -1;
      return '<label class="store-check"><input type="checkbox" value="' + UI.esc(s.name) + '"' + (on ? " checked" : "") + ">" +
        '<span><span class="sn">' + UI.esc(s.name) + '</span><span class="sk">' + UI.esc(s.kind) + "</span></span></label>";
    }).join("");

    if (!$("wiz-progress-fill")) {
      $("wiz-steps").insertAdjacentHTML("beforebegin", '<div class="wiz-progress" aria-hidden="true"><span id="wiz-progress-fill"></span></div>');
    }
    fillFields();
    bind();
    goTo(0);
    renderMediaChecks();
    main.hidden = false;
  }

  function fillFields() {
    $("f-artist").value = draft.artist || user.name;
    $("f-title").value = draft.title || "";
    $("f-featuring").value = draft.featuring || "";
    $("f-genre").value = draft.genre || "";
    $("f-date").value = draft.releaseDate || "";
    $("f-explicit").checked = !!draft.explicit;
    $("f-lyrics").value = draft.lyrics || "";
    lastArtist = $("f-artist").value.trim();
    labelDefault = defaultLabelFor(lastArtist);
    copyrightDefault = defaultCopyrightFor(lastArtist);
    $("f-label").value = draft.labelLine || labelDefault;
    $("f-copyright").value = draft.copyrightLine || copyrightDefault;
    touchedLabel = $("f-label").value.trim() !== labelDefault;
    touchedCopyright = $("f-copyright").value.trim() !== copyrightDefault;
    $("f-upc").value = draft.upc || "";
    $("f-isrc").value = draft.isrc || "";
    renderAudio();
    renderCover();
    renderTracks();
    updateFeatBtn();
  }

  /* ------------------------------ audio / cover ---------------------------- */

  let pendingAudioFile = null;
  let pendingCoverBlob = null;
  let mediaState = { cover: null, audio: null };

  function renderMediaChecks() {
    const panel = $("media-check-panel");
    if (!panel) return;
    const coverHtml = SBMedia.renderSection("Cover art", mediaState.cover, "Pick a JPG or PNG cover. The browser checks format, size, square shape and resolution.");
    const audioHtml = SBMedia.renderSection("Audio file", mediaState.audio, "Pick a WAV, FLAC or MP3 file. The browser checks format, sample rate, channels and length.");
    const fails = mediaFails();
    panel.innerHTML = '<div class="media-check-grid">' + coverHtml + audioHtml + "</div>" +
      (fails.length
        ? '<p class="media-summary media-summary--bad">Fix the failed checks before you submit.</p>'
        : '<p class="hint media-summary">Hard fails block submit. Warnings only warn.</p>');
  }
  function mediaFails() {
    const out = [];
    ["cover", "audio"].forEach(function (kind) {
      const res = mediaState[kind];
      if (!res || res.rejected) return;
      res.checks.forEach(function (c) {
        if (c.status === "fail") out.push((kind === "cover" ? "Cover" : "Audio") + " " + c.name.toLowerCase() + ": " + (c.hint || c.detail) + " ");
      });
    });
    return out;
  }
  function mediaWarnList() {
    const out = [];
    ["cover", "audio"].forEach(function (kind) {
      const res = mediaState[kind];
      if (!res) return;
      res.checks.forEach(function (c) {
        if (c.status !== "pass") out.push((kind === "cover" ? "Cover" : "Audio") + ": " + c.name + " — " + (c.hint || c.detail));
      });
    });
    return out;
  }

  function renderAudio() {
    const chip = $("audio-chip");
    if (!draft.audioName) {
      chip.innerHTML = "";
      $("audio-drop-title").textContent = "Choose your master";
      $("audio-drop-hint").textContent = "Click to pick a WAV or FLAC file. WAV is converted to FLAC on save; the raw WAV is dropped after conversion.";
      return;
    }
    $("audio-drop-title").textContent = "Audio file attached";
    $("audio-drop-hint").textContent = "Click to replace the file. It uploads to private storage when you save.";
    const state = draft.audioKey
      ? "Stored" + (draft.audioFormat ? " (" + draft.audioFormat.toUpperCase() + ")" : "")
      : (pendingAudioFile ? "Ready to upload. WAV becomes FLAC on save." : "Not uploaded yet");
    chip.innerHTML = '<div class="file-chip" style="margin-top:10px"><div><div class="fname">' + UI.esc(draft.audioName) +
      '</div><div class="fmeta">' + (draft.audioSize ? UI.fileSize(draft.audioSize) + " · " : "") + UI.esc(state) + '</div></div>' +
      '<button type="button" class="btn btn--sm" id="audio-remove">Remove</button></div>';
    $("audio-remove").addEventListener("click", function () {
      draft.audioName = "";
      draft.audioSize = 0;
      draft.audioKey = "";
      draft.audioFormat = "";
      pendingAudioFile = null;
      mediaState.audio = null;
      $("f-audio").value = "";
      renderAudio();
      renderMediaChecks();
      UI.toast("Audio file removed.");
    });
  }

  function renderCover() {
    const box = $("cover-preview");
    if (draft.coverDataUrl) {
      box.innerHTML = '<div class="cover"><img src="' + UI.esc(draft.coverDataUrl) + '" alt="Cover art preview"></div>' +
        '<button type="button" class="btn" id="cover-remove">Remove cover</button>';
      $("cover-remove").addEventListener("click", function () {
        draft.coverDataUrl = "";
        draft.coverKey = "";
        pendingCoverBlob = null;
        mediaState.cover = null;
        $("f-cover").value = "";
        renderCover();
        renderMediaChecks();
      });
      $("cover-hint").textContent = pendingCoverBlob
        ? "Cover art is ready. On save it is uploaded as WebP, max 3000×3000 px. See the checks below."
        : "Cover art is stored. Replace it any time before you submit.";
      $("cover-drop-title").textContent = "Replace cover art";
    } else {
      box.innerHTML = '<div class="cover">' + UI.coverSVG(draft) + "</div>";
      $("cover-hint").textContent = "No cover yet? We will use generated cover art until you upload one.";
      $("cover-drop-title").textContent = "Upload cover art";
    }
  }

  /* --------------------------------- tracks -------------------------------- */

  // Track 1 is the main track title (#f-title). extraTracks holds tracks 2, 3, ...
  function renderTracks() {
    $("extra-tracks").innerHTML = extraTracks.map(function (t, i) {
      return '<div class="split-edit track-edit" data-i="' + i + '">' +
        '<input class="input" type="text" maxlength="120" data-track="' + i + '" placeholder="Track ' + (i + 2) + ' title" aria-label="Track ' + (i + 2) + ' title" value="' + UI.esc(t) + '">' +
        '<button type="button" class="icon-btn" data-act="remove-track" aria-label="Remove track ' + (i + 2) + '">×</button>' +
      "</div>";
    }).join("");
    const total = 1 + extraTracks.length;
    const max = limits.maxTracks;
    if (max === Infinity) {
      $("track-count").textContent = total + (total === 1 ? " track" : " tracks") + " · unlimited on " + plan.name;
    } else {
      $("track-count").textContent = total + " of " + max + " track" + (max === 1 ? "" : "s");
    }
    const atMax = max !== Infinity && total >= max;
    $("track-add").disabled = atMax;
    $("track-limit-hint").textContent = max === Infinity
      ? "Your " + plan.name + " plan includes unlimited tracks per release."
      : atMax
        ? "The " + plan.name + " plan allows up to " + max + " tracks per release. Upgrade to add more."
        : "The " + plan.name + " plan allows up to " + max + " tracks per release.";
    setErr("e-tracks", "");
  }

  /* --------------------------------- splits -------------------------------- */

  function updateSplitTotal() {
    const total = splitSum();
    const el = $("split-total");
    const ok = Math.abs(total - 100) <= 0.01;
    el.classList.toggle("is-bad", !ok);
    let note = "OK — adds up to 100%";
    if (!ok) note = total < 100 ? fmtPct(100 - total) + "% left to assign" : fmtPct(total - 100) + "% over 100%";
    el.innerHTML = "<span>Total allocated</span><strong>" + fmtPct(total) + "%</strong><span>" + note + "</span>";
  }

  function updateFeatBtn() {
    const btn = $("split-feat");
    if (!btn) return;
    if (!plan.splits) { btn.hidden = true; return; }
    const names = featNames().filter(function (n) {
      return !splits.some(function (s) { return s.name.trim().toLowerCase() === n.toLowerCase(); });
    });
    if (!names.length) { btn.hidden = true; return; }
    btn.hidden = false;
    btn.textContent = "+ Add featuring artist" + (names.length > 1 ? "s" : "") + " (" + names.length + ")";
    btn.dataset.names = names.join("|");
  }

  function renderSplits() {
    const lock = !plan.splits;
    $("split-rows").innerHTML = splits.map(function (s, i) {
      const primary = i === 0;
      return '<div class="split-edit" data-i="' + i + '">' +
        '<input class="input" type="text" data-field="name" maxlength="80" placeholder="Collaborator name" value="' + UI.esc(s.name) + '"' + (primary ? ' readonly aria-label="Primary artist name"' : ' aria-label="Collaborator ' + (i + 1) + ' name"') + ">" +
        '<select class="select" data-field="role" aria-label="Role"' + (lock ? " disabled" : "") + ">" + CFG.roles.map(function (r) {
          return '<option value="' + UI.esc(r) + '"' + (r === s.role ? " selected" : "") + ">" + UI.esc(r) + "</option>";
        }).join("") + "</select>" +
        '<input class="input pct" type="number" data-field="percent" min="0" max="100" step="0.01" inputmode="decimal" value="' + fmtPct(s.percent) + '" aria-label="Share percent"' + (lock ? " readonly" : "") + ">" +
        '<button type="button" class="icon-btn" data-act="remove" aria-label="Remove collaborator"' + (primary ? " disabled" : "") + ">×</button>" +
      "</div>";
    }).join("");
    $("split-add").hidden = lock;
    $("split-even").hidden = lock;
    updateSplitTotal();
    updateFeatBtn();
    setErr("e-splits", "");
  }

  /* ------------------------------- validation ------------------------------ */

  const FOCUS = { artist: "f-artist", title: "f-title", genre: "f-genre", date: "f-date", label: "f-label", copyright: "f-copyright", upc: "f-upc", isrc: "f-isrc" };
  function fail(field) {
    const el = field ? $(FOCUS[field] || field) : null;
    if (el && el.focus) { try { el.focus(); } catch (e) { /* ignore */ } }
    shakeStep();
    return false;
  }
  function clearStepErrors(s) {
    document.querySelectorAll('[data-step="' + s + '"] .error').forEach(function (el) { el.textContent = ""; });
  }

  function collect() {
    draft.artist = $("f-artist").value.trim();
    draft.title = $("f-title").value.trim();
    draft.featuring = featNames().join(", ");
    draft.genre = $("f-genre").value;
    draft.releaseDate = $("f-date").value;
    draft.explicit = $("f-explicit").checked;
    draft.lyrics = $("f-lyrics").value.replace(/\r\n/g, "\n").trim();
    draft.tracks = [draft.title].concat(extraTracks.map(function (t) { return String(t || "").trim(); }));
    draft.labelLine = $("f-label").value.trim();
    draft.copyrightLine = $("f-copyright").value.trim();
    draft.upc = $("f-upc").value.trim();
    draft.isrc = $("f-isrc").value.trim();
    draft.stores = Array.from(document.querySelectorAll("#store-checks input:checked")).map(function (i) { return i.value; });
    if (plan.splits) {
      draft.splits = splits.map(function (s) { return { name: s.name.trim(), role: s.role, percent: Number(s.percent) || 0 }; });
    } else {
      draft.splits = [{ name: draft.artist || user.name, role: "Primary artist", percent: 100 }];
    }
  }

  function ensureCodes() {
    if (!$("f-upc").value.trim()) { const upc = SB.newUPC(); $("f-upc").value = upc; draft.upc = upc; }
    if (!$("f-isrc").value.trim()) { const isrc = SB.newISRC(); $("f-isrc").value = isrc; draft.isrc = isrc; }
  }

  function validateStep(s) {
    const ok = validateStepInner(s);
    if (!ok) shakeStep();
    return ok;
  }
  function validateStepInner(s) {
    clearStepErrors(s);
    if (s === 0) {
      collect();
      if (!draft.artist) { setErr("e-artist", "Enter the artist name."); return fail("artist"); }
      if (!draft.title) { setErr("e-title", "Enter the track title."); return fail("title"); }
      if (!draft.genre) { setErr("e-genre", "Choose a genre."); return fail("genre"); }
      const total = 1 + extraTracks.length;
      if (limits.maxTracks !== Infinity && total > limits.maxTracks) {
        const extra = total - limits.maxTracks;
        setErr("e-tracks", "The " + plan.name + " plan allows up to " + limits.maxTracks + " tracks per release. This release has " + total + ". Remove " + extra + " track" + (extra === 1 ? "" : "s") + " or upgrade your plan.");
        return false;
      }
      const emptyAt = extraTracks.findIndex(function (t) { return !String(t || "").trim(); });
      if (emptyAt >= 0) {
        setErr("e-tracks", "Add a title for track " + (emptyAt + 2) + ", or remove the empty track.");
        const el = $("extra-tracks").querySelector('[data-track="' + emptyAt + '"]');
        if (el) el.focus();
        return false;
      }
      return true;
    }
    if (s === 2) {
      collect();
      if (!draft.releaseDate) { setErr("e-date", "Pick a release date."); return fail("date"); }
      const earliest = SB.earliestReleaseDate(plan);
      if (draft.releaseDate < SB.todayISO()) {
        setErr("e-date", "The release date cannot be in the past. Pick a date from " + UI.fmtDate(earliest) + " onward.");
        return fail("date");
      }
      if (draft.releaseDate < earliest) {
        setErr("e-date", "The " + plan.name + " plan needs at least " + limits.leadDays + " days between submitting a release and its release date. Pick " + UI.fmtDate(earliest) + " or later.");
        return fail("date");
      }
      if (!draft.labelLine) { setErr("e-label", "Add a label line. Example: ℗ " + new Date().getFullYear() + " " + SB.planLabelName(plan, draft.artist || "Artist")); return fail("label"); }
      if (!plan.customLabel && !labelOK(draft.labelLine)) {
        setErr("e-label", "The " + plan.name + " plan uses the fixed label name “" + plan.labelName + "” and you cannot change it. Set the label line back to “" + defaultLabelFor(draft.artist || "Artist") + "”, or upgrade to a plan with a custom label name.");
        return fail("label");
      }
      if (!draft.copyrightLine) { setErr("e-copyright", "Add a copyright line. Example: © " + new Date().getFullYear() + " " + (draft.artist || "Artist")); return fail("copyright"); }
      if (draft.upc && !/^\d{8,14}$/.test(draft.upc)) { setErr("e-upc", "UPC must be 8 to 14 digits. Leave it empty to auto-generate."); return fail("upc"); }
      if (draft.isrc && !/^[A-Z]{2}-?[A-Z0-9]{3}-?\d{2}-?\d{5}$/.test(draft.isrc)) { setErr("e-isrc", "ISRC should look like QZ-SLB-26-00001. Leave it empty to auto-generate."); return fail("isrc"); }
      return true;
    }
    if (s === 3) {
      collect();
      if (!draft.stores.length) { setErr("e-stores", "Pick at least one store."); return false; }
      return true;
    }
    if (s === 4) {
      collect();
      if (!splits.length) { setErr("e-splits", "Add at least the primary artist."); return false; }
      if (splits.some(function (x) { return !x.name.trim(); })) { setErr("e-splits", "Add a name for every collaborator."); return false; }
      const total = splitSum();
      if (Math.abs(total - 100) > 0.01) {
        setErr("e-splits", "Shares must add up to 100%. Right now they add up to " + fmtPct(total) + "%.");
        return false;
      }
      return true;
    }
    return true;
  }

  /* ---------------------------------- steps -------------------------------- */

  function renderSteps() {
    $("wiz-steps").innerHTML = STEPS.map(function (st, i) {
      const state = i === step ? " is-active" : (i < step ? " is-done" : "");
      return '<li><button type="button" class="wiz-step' + state +
        '" data-step="' + i + '"' + (i < step ? "" : " disabled") + ' aria-current="' + (i === step ? "step" : "false") + '">' +
        '<span class="n">' + (i < step ? '✓<span class="sr-only">done</span>' : String(i + 1).padStart(2, "0")) + "</span><span>" + st.label + "</span></button></li>";
    }).join("");
    const fill = $("wiz-progress-fill");
    if (fill) fill.style.width = Math.round(((step + 1) / STEPS.length) * 100) + "%";
    const box = $("wiz-steps");
    box.querySelectorAll("button").forEach(function (b) {
      b.addEventListener("click", function () {
        const n = Number(b.dataset.step);
        if (n < step) { collect(); goTo(n); }
      });
    });
    // Narrow screens scroll the step bar sideways: keep the active step in view.
    const active = box.querySelector(".wiz-step.is-active");
    if (active) {
      requestAnimationFrame(function () {
        if (box.scrollWidth <= box.clientWidth + 1) return;
        const br = box.getBoundingClientRect();
        const ar = active.getBoundingClientRect();
        let left = box.scrollLeft;
        if (ar.left < br.left + 18) left -= (br.left + 18 - ar.left);
        else if (ar.right > br.right - 24) left += (ar.right - (br.right - 24));
        if (left !== box.scrollLeft) {
          const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          box.scrollTo({ left: Math.max(0, left), behavior: reduce ? "auto" : "smooth" });
        }
      });
    }
  }

  function goTo(n) {
    const prev = step;
    step = Math.max(0, Math.min(STEPS.length - 1, n));
    document.querySelectorAll(".wiz-body").forEach(function (el) {
      const on = Number(el.dataset.step) === step;
      el.hidden = !on;
      if (on) {
        el.classList.remove("is-enter", "is-enter-back");
        void el.offsetWidth;
        el.classList.add(step < prev ? "is-enter-back" : "is-enter");
      }
    });
    renderSteps();
    $("wiz-kicker").textContent = "Step " + (step + 1) + " of " + STEPS.length;
    $("wiz-heading").textContent = STEPS[step].heading;
    $("wiz-desc").textContent = STEPS[step].desc;
    $("btn-back").hidden = step === 0;
    $("btn-next").hidden = step === STEPS.length - 1;
    $("btn-submit").hidden = step !== STEPS.length - 1;
    $("btn-draft").textContent = mode === "edit" ? "Save changes" : "Save as draft";
    $("wiz-error").hidden = true;
    if (step === 1) renderMediaChecks();
    if (step === 4) renderSplits();
    if (step === 5) renderReview();
    window.scrollTo(0, 0);
  }

  function showStepError(s, msg) {
    const box = $("wiz-error");
    box.textContent = msg;
    box.hidden = false;
    shakeStep();
  }

  /* --------------------------------- review -------------------------------- */

  function renderReview() {
    ensureCodes();
    collect();
    const total = splitSum();
    const warns = [];
    if (!draft.audioName) warns.push("No audio file attached. Add a master before you submit.");
    if (!draft.coverDataUrl) warns.push("No cover uploaded. The generated cover art below will be used.");
    mediaWarnList().forEach(function (w) { warns.push(w); });
    const storesHtml = draft.stores.length
      ? '<div class="chips">' + draft.stores.map(function (s) { return '<span class="chip">' + UI.esc(s) + "</span>"; }).join("") + "</div>"
      : '<p class="review-warn">No stores selected.</p>';
    const splitHtml = splits.length
      ? splits.map(function (s) {
          return '<div class="review-line"><span>' + UI.esc(s.role || "Collaborator") + "</span><strong>" + UI.esc(s.name || "—") + " · " + fmtPct(s.percent) + "%</strong></div>";
        }).join("")
      : '<p class="review-warn">No splits.</p>';
    const previewRel = { title: draft.title, coverDataUrl: draft.coverDataUrl, cover: draft.cover };

    $("review-box").innerHTML =
      '<div class="review-box">' +
        '<div class="review-top">' + UI.cover(previewRel) +
          "<div><h3>" + UI.esc(draft.title || "Untitled track") + (draft.explicit ? ' <span class="pill pill--in_review">Explicit</span>' : "") + "</h3>" +
          "<p>" + UI.esc(draft.artist || "Artist") + (draft.featuring ? " feat. " + UI.esc(draft.featuring) : "") + " · " + UI.esc(draft.genre || "No genre") + "</p></div>" +
        "</div>" +
        '<div class="review-cols">' +
          "<div>" +
            '<div class="review-line"><span>Release date</span><strong>' + UI.fmtDate(draft.releaseDate) + "</strong></div>" +
            '<div class="review-line"><span>Tracks</span><strong>' + (draft.tracks || []).length + ((draft.tracks || []).length === 1 ? " track" : " tracks") + (limits.maxTracks !== Infinity ? " of " + limits.maxTracks + " max" : "") + "</strong></div>" +
            '<div class="review-line"><span>UPC</span><strong class="mono">' + (draft.upc || "Auto on submit") + "</strong></div>" +
            '<div class="review-line"><span>ISRC</span><strong class="mono">' + (draft.isrc || "Auto on submit") + "</strong></div>" +
            '<div class="review-line"><span>Audio</span><strong>' + (draft.audioName ? UI.esc(draft.audioName) : "Not attached") + "</strong></div>" +
          "</div>" +
          "<div>" +
            '<div class="review-line"><span>Label line</span><strong>' + UI.esc(draft.labelLine || "—") + "</strong></div>" +
            '<div class="review-line"><span>Copyright</span><strong>' + UI.esc(draft.copyrightLine || "—") + "</strong></div>" +
            '<div class="review-line"><span>Lyrics</span><strong>' + (draft.lyrics ? draft.lyrics.split("\n").length + " line" + (draft.lyrics.split("\n").length === 1 ? "" : "s") : "None") + "</strong></div>" +
            '<div class="review-line"><span>Splits total</span><strong>' + fmtPct(total) + "%</strong></div>" +
          "</div>" +
        "</div>" +
        '<div><div class="mono-label" style="margin-bottom:8px">Stores (' + draft.stores.length + ")</div>" + storesHtml + "</div>" +
        '<div><div class="mono-label" style="margin-bottom:8px">Royalty splits</div>' + splitHtml + "</div>" +
        ((draft.tracks || []).length > 1 ? '<div><div class="mono-label" style="margin-bottom:8px">Tracklist (' + draft.tracks.length + ')</div>' + draft.tracks.map(function (t, i) { return '<div class="review-line"><span>' + String(i + 1).padStart(2, "0") + "</span><strong>" + UI.esc(t) + "</strong></div>"; }).join("") + "</div>" : "") +
        (warns.length ? '<div>' + warns.map(function (w) { return '<p class="review-warn">• ' + w + "</p>"; }).join("") + "</div>" : "") +
      "</div>";
  }

  /* ---------------------------------- save --------------------------------- */

  function setUploadProgress(on, label) {
    let box = $("upload-progress");
    if (!on) { if (box) box.hidden = true; return; }
    if (!box) {
      box = document.createElement("div");
      box.id = "upload-progress";
      box.className = "upload-progress";
      box.setAttribute("role", "status");
      box.innerHTML = '<div class="upload-progress-label"></div><div class="upload-progress-track"><span></span></div>';
      const host = $("wiz-notice");
      if (host && host.parentNode) host.parentNode.insertBefore(box, host.nextSibling);
      else document.querySelector(".wiz-panel").prepend(box);
    }
    box.hidden = false;
    box.querySelector(".upload-progress-label").textContent = label || "Uploading…";
  }

  async function persist(status) {
    draft.userId = user.id;
    draft.tracks = (draft.tracks || []).map(function (t) { return String(t || "").trim(); }).filter(Boolean);
    if (!draft.tracks.length) draft.tracks = [draft.title || "Untitled"];
    if (!draft.slug) draft.slug = SB.uniqueSlug(draft.artist || user.name, draft.title, draft.id);
    if (!draft.createdAt) draft.createdAt = new Date().toISOString();
    draft.status = status;
    draft.splits = splits.map(function (s) {
      return { name: s.name.trim() || (s.role === "Primary artist" ? (draft.artist || "Artist") : "Collaborator"), role: s.role, percent: Number(s.percent) || 0 };
    });
    if (status === "in_review") {
      draft.submittedAt = new Date().toISOString();
      if (!draft.upc) draft.upc = SB.newUPC();
      if (!draft.isrc) draft.isrc = SB.newISRC();
    }
    // Upload pending files first. WAV masters become FLAC on the server; covers are sent as WebP.
    if (pendingAudioFile) {
      UI.toast("Uploading audio. WAV files are converted to FLAC…");
      setUploadProgress(true, "Uploading audio…");
      const up = await SB.uploadFile("audio", pendingAudioFile, pendingAudioFile.name);
      setUploadProgress(!!pendingCoverBlob, pendingCoverBlob ? "Uploading cover art…" : "");
      if (!up || !up.ok) { setUploadProgress(false); return up || { ok: false, error: "Could not upload the audio file. Try again." }; }
      draft.audioKey = up.file.key;
      draft.audioName = up.file.name;
      draft.audioSize = up.file.size;
      draft.audioFormat = up.file.format;
      pendingAudioFile = null;
      if (up.file.converted) UI.toast("WAV converted to FLAC. Saved " + UI.fileSize(Math.max(0, (up.file.originalSize || 0) - up.file.size)) + ".");
    }
    if (pendingCoverBlob) {
      setUploadProgress(true, "Uploading cover art…");
      const ext = pendingCoverBlob.type === "image/png" ? "png" : pendingCoverBlob.type === "image/jpeg" ? "jpg" : "webp";
      const up = await SB.uploadFile("cover", pendingCoverBlob, "cover." + ext);
      setUploadProgress(false);
      if (!up || !up.ok) return up || { ok: false, error: "Could not upload the cover art. Try again." };
      draft.coverKey = up.file.key;
      pendingCoverBlob = null;
    }
    // The server checks the plan rules again, assigns the id and slug, and stores the release.
    const res = await SB.saveRelease(draft);
    setUploadProgress(false);
    if (!res || !res.ok) return res || { ok: false, error: "Could not save the release. Try again." };
    draft = JSON.parse(JSON.stringify(res.release));
    return res;
  }

  /* --------------------------------- events -------------------------------- */

  function bind() {
    // Drop zones: drag a file onto the box, or click to pick one.
    [["audio-drop", "f-audio"], ["cover-drop", "f-cover"]].forEach(function (pair) {
      const drop = $(pair[0]);
      const input = $(pair[1]);
      if (!drop || !input) return;
      ["dragenter", "dragover"].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("is-drag"); });
      });
      ["dragleave", "dragend"].forEach(function (ev) {
        drop.addEventListener(ev, function () { drop.classList.remove("is-drag"); });
      });
      drop.addEventListener("drop", function (e) {
        e.preventDefault();
        drop.classList.remove("is-drag");
        const files = e.dataTransfer && e.dataTransfer.files;
        if (!files || !files.length) return;
        try {
          input.files = files;
          input.dispatchEvent(new Event("change", { bubbles: true }));
        } catch (err) { /* browser refused the drop; the picker still works */ }
      });
    });

    // Artist name: keep the primary split name and default legal lines in sync
    $("f-artist").addEventListener("input", function () {
      const v = $("f-artist").value.trim();
      if (splits.length && splits[0].role === "Primary artist" && (splits[0].name === lastArtist || !splits[0].name)) {
        splits[0].name = v;
        const first = $("split-rows").querySelector('[data-i="0"] [data-field="name"]');
        if (first) first.value = v;
      }
      if (!touchedLabel) { labelDefault = defaultLabelFor(v); $("f-label").value = labelDefault; }
      if (!touchedCopyright) { copyrightDefault = defaultCopyrightFor(v); $("f-copyright").value = copyrightDefault; }
      lastArtist = v;
      setErr("e-artist", "");
    });
    $("f-title").addEventListener("input", function () { setErr("e-title", ""); });
    $("f-genre").addEventListener("change", function () { setErr("e-genre", ""); });
    $("f-featuring").addEventListener("input", updateFeatBtn);
    $("f-date").addEventListener("change", function () { setErr("e-date", ""); });
    $("f-label").addEventListener("input", function () {
      touchedLabel = $("f-label").value.trim() !== labelDefault;
      setErr("e-label", "");
    });
    $("f-copyright").addEventListener("input", function () {
      touchedCopyright = $("f-copyright").value.trim() !== copyrightDefault;
      setErr("e-copyright", "");
    });
    $("f-upc").addEventListener("input", function () { setErr("e-upc", ""); });
    $("f-isrc").addEventListener("input", function () { setErr("e-isrc", ""); });
    $("btn-upc").addEventListener("click", function () {
      $("f-upc").value = SB.newUPC();
      setErr("e-upc", "");
      UI.toast("UPC generated. You can replace it with your own.");
    });
    $("btn-isrc").addEventListener("click", function () {
      $("f-isrc").value = SB.newISRC();
      setErr("e-isrc", "");
      UI.toast("ISRC generated. You can replace it with your own.");
    });

    $("f-audio").addEventListener("change", function () {
      const file = $("f-audio").files[0];
      if (!file) return;
      draft.audioName = file.name;
      draft.audioSize = file.size;
      draft.audioKey = "";
      draft.audioFormat = "";
      pendingAudioFile = file;
      mediaState.audio = { checking: true, ok: true, checks: [] };
      renderAudio();
      renderMediaChecks();
      SBMedia.checkAudio(file).then(function (res) {
        if (pendingAudioFile !== file) return;
        mediaState.audio = res;
        renderMediaChecks();
        if (!res.ok) {
          UI.toast("Audio check failed. Read the list below and pick a different file.", "error");
        } else {
          UI.toast(/\.wav$/i.test(file.name) ? "WAV attached. It will be converted to FLAC and uploaded when you save." : "Audio file attached. It will be uploaded when you save.");
        }
      }).catch(function () {
        if (pendingAudioFile !== file) return;
        mediaState.audio = null;
        renderMediaChecks();
      });
    });

    $("f-cover").addEventListener("change", function () {
      const file = $("f-cover").files[0];
      if (!file) return;
      const ext = (String(file.name).match(/\.([a-z0-9]+)$/i) || [])[1] || "";
      const okType = /^(image\/jpeg|image\/png)$/i.test(file.type) || /^(jpe?g|png)$/i.test(ext);
      if (!okType) {
        mediaState.cover = Object.assign(SBMedia.checkCover(file, null), { rejected: true });
        renderMediaChecks();
        UI.toast("Pick a JPG or PNG image.", "error");
        $("f-cover").value = "";
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        mediaState.cover = Object.assign(SBMedia.checkCover(file, null), { rejected: true });
        renderMediaChecks();
        UI.toast("That cover is over 10 MB. Pick a smaller file.", "error");
        $("f-cover").value = "";
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        mediaState.cover = SBMedia.checkCover(file, { width: img.naturalWidth, height: img.naturalHeight });
        try {
          const size = 600;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");
          const side = Math.min(img.naturalWidth, img.naturalHeight);
          if (!side) throw new Error("bad image");
          const sx = (img.naturalWidth - side) / 2;
          const sy = (img.naturalHeight - side) / 2;
          ctx.fillStyle = "#0a0a0c";
          ctx.fillRect(0, 0, size, size);
          ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          draft.coverDataUrl = canvas.toDataURL("image/jpeg", 0.82);
          // Full cover for storage: WebP, max 3000 x 3000 px.
          const target = Math.max(1, Math.min(3000, side));
          const big = document.createElement("canvas");
          big.width = target;
          big.height = target;
          const bctx = big.getContext("2d");
          bctx.fillStyle = "#0a0a0c";
          bctx.fillRect(0, 0, target, target);
          bctx.drawImage(img, sx, sy, side, side, 0, 0, target, target);
          const done = function (blob) {
            URL.revokeObjectURL(url);
            pendingCoverBlob = blob || null;
            draft.coverKey = "";
            renderCover();
            renderMediaChecks();
            const failed = mediaState.cover && !mediaState.cover.ok;
            UI.toast(failed
              ? "Cover attached, but it failed a check. Fix the list below before you submit."
              : (blob
                ? "Cover art ready (" + target + "×" + target + " WebP). It uploads when you save."
                : "Cover art added. It uploads when you save."), failed ? "error" : undefined);
          };
          if (big.toBlob) {
            big.toBlob(function (blob) {
              if (blob) done(blob);
              else big.toBlob(function (b2) { done(b2); }, "image/jpeg", 0.9);
            }, "image/webp", 0.86);
          } else done(null);
        } catch (err) {
          URL.revokeObjectURL(url);
          $("f-cover").value = "";
          mediaState.cover = Object.assign(SBMedia.checkCover(file, null), { rejected: true });
          renderMediaChecks();
          UI.toast("Could not read that image. Try another file.", "error");
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        $("f-cover").value = "";
        mediaState.cover = Object.assign(SBMedia.checkCover(file, { width: 0, height: 0 }), { rejected: true });
        renderMediaChecks();
        UI.toast("Could not read that image. Try another file.", "error");
      };
      img.src = url;
    });

    $("track-add").addEventListener("click", function () {
      if (limits.maxTracks !== Infinity && 1 + extraTracks.length >= limits.maxTracks) {
        setErr("e-tracks", "The " + plan.name + " plan allows up to " + limits.maxTracks + " tracks per release. Remove a track or upgrade your plan to add more.");
        return;
      }
      extraTracks.push("");
      renderTracks();
      const inputs = $("extra-tracks").querySelectorAll("[data-track]");
      if (inputs.length) inputs[inputs.length - 1].focus();
    });
    $("extra-tracks").addEventListener("input", function (e) {
      const inp = e.target.closest("[data-track]");
      if (!inp) return;
      extraTracks[Number(inp.dataset.track)] = inp.value;
      setErr("e-tracks", "");
    });
    $("extra-tracks").addEventListener("click", function (e) {
      const btn = e.target.closest('[data-act="remove-track"]');
      if (!btn) return;
      const row = btn.closest(".track-edit");
      if (!row) return;
      extraTracks.splice(Number(row.dataset.i), 1);
      renderTracks();
    });

    $("stores-all").addEventListener("click", function () {
      document.querySelectorAll("#store-checks input").forEach(function (i) { i.checked = true; });
      setErr("e-stores", "");
    });
    $("stores-none").addEventListener("click", function () {
      document.querySelectorAll("#store-checks input").forEach(function (i) { i.checked = false; });
    });
    $("store-checks").addEventListener("change", function () { setErr("e-stores", ""); });

    $("split-rows").addEventListener("input", function (e) {
      const row = e.target.closest(".split-edit");
      if (!row) return;
      const i = Number(row.dataset.i);
      const field = e.target.dataset.field;
      if (field === "percent") {
        let v = parseFloat(e.target.value);
        if (!isFinite(v)) v = 0;
        splits[i].percent = Math.max(0, Math.min(100, v));
        updateSplitTotal();
      } else if (field === "name" || field === "role") {
        splits[i][field] = e.target.value;
      }
      setErr("e-splits", "");
    });
    $("split-rows").addEventListener("click", function (e) {
      const btn = e.target.closest('[data-act="remove"]');
      if (!btn) return;
      const row = btn.closest(".split-edit");
      const i = Number(row.dataset.i);
      if (i === 0) return;
      collect();
      splits.splice(i, 1);
      renderSplits();
    });
    $("split-add").addEventListener("click", function () {
      collect();
      splits.push({ name: "", role: "Collaborator", percent: 0 });
      renderSplits();
      const inputs = $("split-rows").querySelectorAll('[data-field="name"]');
      const last = inputs[inputs.length - 1];
      if (last) last.focus();
    });
    $("split-feat").addEventListener("click", function () {
      const names = (this.dataset.names || "").split("|").filter(Boolean);
      if (!names.length) return;
      collect();
      names.forEach(function (n) { splits.push({ name: n, role: "Featured artist", percent: 0 }); });
      renderSplits();
    });
    $("split-even").addEventListener("click", function () {
      collect();
      const n = splits.length;
      if (!n) return;
      if (n === 1) { splits[0].percent = 100; }
      else {
        const base = Math.floor((100 / n) * 100) / 100;
        let used = 0;
        for (let i = 1; i < n; i++) { splits[i].percent = base; used += base; }
        splits[0].percent = Math.round((100 - used) * 100) / 100;
      }
      renderSplits();
    });

    $("btn-next").addEventListener("click", function () {
      if (step === 0) {
        const ok = validateStep(0);
        if (!ok) return;
      } else if (step === 4) {
        if (!validateStep(4)) return;
        collect();
        goTo(5);
        return;
      } else if (!validateStep(step)) {
        return;
      }
      collect();
      goTo(step + 1);
    });

    $("btn-back").addEventListener("click", function () {
      collect();
      goTo(step - 1);
    });

    $("btn-draft").addEventListener("click", async function () {
      collect();
      if (!$("f-title").value.trim()) {
        if (step !== 0) goTo(0);
        setErr("e-title", "Add a track title before saving a draft.");
        $("f-title").focus();
        return;
      }
      const btn = $("btn-draft");
      btn.disabled = true;
      const res = await persist("draft");
      btn.disabled = false;
      if (!res.ok) {
        UI.toast(res.error || "Could not save the draft. Try again.", "error");
        return;
      }
      location.href = "../release/?id=" + encodeURIComponent(draft.id) + "&msg=draft";
    });

    $("btn-submit").addEventListener("click", async function () {
      collect();
      const hardFails = mediaFails();
      if (hardFails.length) {
        if (step !== 1) goTo(1);
        const msg = "Fix these file checks before you submit: " + hardFails.join("");
        showStepError(1, msg);
        UI.toast("Some file checks failed. Fix them before you submit.", "error");
        return;
      }
      const order = [0, 2, 3, 4];
      for (let k = 0; k < order.length; k++) {
        const s = order[k];
        if (!validateStep(s)) {
          if (s !== step) goTo(s);
          const firstErr = document.querySelector('[data-step="' + s + '"] .error:not(:empty)');
          if (firstErr) showStepError(s, firstErr.textContent);
          return;
        }
      }
      collect();
      ensureCodes();
      // Plan rules: tracks per release, fixed label name, splits and release frequency.
      const check = SB.checkReleaseAllowed(user, draft);
      if (!check.ok) {
        const err = check.errors[0];
        if (err.code === "tracks") { if (step !== 0) goTo(0); setErr("e-tracks", err.message); }
        else if (err.code === "date") { if (step !== 2) goTo(2); setErr("e-date", err.message); }
        else if (err.code === "label") { if (step !== 2) goTo(2); setErr("e-label", err.message); }
        else if (err.code === "splits") { if (step !== 4) goTo(4); setErr("e-splits", err.message); }
        showStepError(step, check.errors.map(function (e) { return e.message; }).join(" "));
        UI.toast(err.message, "error");
        return;
      }
      if (!$("f-confirm").checked) {
        setErr("e-confirm", "Please confirm that you own or control the rights to this recording.");
        $("f-confirm").focus();
        return;
      }
      const warns = [];
      if (!draft.audioName) warns.push("No audio file attached");
      if (!draft.coverDataUrl) warns.push("Generated cover art will be used");
      const ok = await UI.confirm({
        kicker: "Submit for review",
        title: "Submit “" + draft.title + "” for review?",
        body: "The sailboat team checks your metadata and artwork, then delivers the release to " + draft.stores.length + " stores by hand." +
          (warns.length ? " Note: " + warns.join(", ") + "." : ""),
        confirmText: "Submit for review"
      });
      if (!ok) return;
      const res = await persist("in_review");
      if (!res.ok) {
        const first = res.errors && res.errors[0];
        const msg = res.error || "Could not submit the release. Try again.";
        if (first && first.code === "tracks") { if (step !== 0) goTo(0); setErr("e-tracks", first.message); }
        else if (first && first.code === "date") { if (step !== 2) goTo(2); setErr("e-date", msg); }
        else if (first && first.code === "splits") { if (step !== 4) goTo(4); setErr("e-splits", first.message); }
        else { if (step !== 2) goTo(2); setErr("e-label", msg); }
        showStepError(step, msg);
        UI.toast(msg, "error");
        return;
      }
      showSuccess(resubmit ? "Release resubmitted for review" : "Release submitted for review");
      setTimeout(function () { location.href = "../release/?id=" + encodeURIComponent(draft.id) + "&msg=submitted"; }, 900);
    });
  }

  // Animated success state shown before the page moves to the release page.
  function showSuccess(title) {
    const back = document.createElement("div");
    back.className = "wiz-success-backdrop";
    back.innerHTML = '<div class="wiz-success" role="status" aria-live="polite">' +
      '<svg class="wiz-success-check" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="M15 27l8 8 15-16"/></svg>' +
      "<h2>" + UI.esc(title) + "</h2>" +
      "<p>We sent you an email. Follow the status on your release page.</p>" +
      "</div>";
    document.body.appendChild(back);
  }

  init();
})();
