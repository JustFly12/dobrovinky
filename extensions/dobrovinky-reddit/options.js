const token = document.querySelector("#token");
const status = document.querySelector("#status");

document.querySelector("form").addEventListener("submit", async event => {
  event.preventDefault();
  try {
    await chrome.storage.session.set({ uploadToken: token.value });
    token.value = "";
    status.textContent = "Token saved for this Chrome session.";
  } catch { status.textContent = "Could not save the token."; }
});

document.querySelector("#clear").addEventListener("click", async () => {
  try {
    await chrome.storage.session.remove("uploadToken");
    token.value = "";
    status.textContent = "Token cleared.";
  } catch { status.textContent = "Could not clear the token."; }
});
