const progress = document.querySelector("#review-progress");
const progressLabel = document.querySelector("#review-progress-label");
const previousRatingLink = document.querySelector("[data-previous-rating]");

function reflectRating(form, rating) {
  const previous = form.elements.namedItem("previous");
  if (progress && progressLabel && !previous.value) {
    progress.value += 1;
    progressLabel.textContent = `${progress.value} of ${progress.max} reviewed`;
  }
  previous.value = String(rating.revision);
  if (previousRatingLink) {
    previousRatingLink.href = `/rated?revision=${rating.supersedes}#rating`;
    previousRatingLink.hidden = !rating.supersedes;
    const url = new URL(location.href);
    url.searchParams.set("revision", String(rating.revision));
    url.searchParams.delete("saved");
    history.replaceState(null, "", url);
  }
  form.closest(".rating-panel").querySelector("[data-current-rating]").textContent =
    `Current rating ${rating.label} · ${rating.date}`;
  for (const button of form.querySelectorAll("[data-score]")) {
    const current = Number(button.value) === rating.score;
    button.toggleAttribute("data-current", current);
    button.setAttribute("aria-pressed", String(current));
  }
}

async function saveRating(event) {
  const form = event.target;
  const button = event.submitter;
  if (!(form instanceof HTMLFormElement) || !form.matches("[data-rating-form]") || !button?.matches("[data-score]")) return;
  event.preventDefault();
  if (form.dataset.pending === "true") return;

  const body = new URLSearchParams(new FormData(form));
  body.set("score", button.value);
  const buttons = form.querySelectorAll("[data-score]");
  const status = form.querySelector(".save-status");
  form.dataset.pending = "true";
  for (const score of buttons) score.setAttribute("aria-disabled", "true");
  status.dataset.state = "pending";
  status.textContent = "Saving…";

  try {
    const response = await fetch(form.action, {
      method: "POST",
      headers: { Accept: "application/json" },
      body,
      redirect: "error",
    });
    const result = await response.json();
    if (response.ok) {
      reflectRating(form, result.rating);
      status.dataset.state = "saved";
      status.textContent = `Saved ${result.rating.label}`;
    } else {
      status.dataset.state = "error";
      if (response.status === 409 && result.rating) {
        reflectRating(form, result.rating);
        status.textContent = "Score changed in another tab. Tap a score to save your draft.";
      } else {
        status.textContent = result.message;
      }
    }
  } catch {
    status.dataset.state = "error";
    status.textContent = "The save could not be confirmed. Tap a score to try again.";
  } finally {
    delete form.dataset.pending;
    for (const score of buttons) score.removeAttribute("aria-disabled");
  }
}

document.addEventListener("submit", saveRating);
