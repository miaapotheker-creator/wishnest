(() => {
  const SUPABASE_URL = "https://qjmmtvkthrfkwstnaftz.supabase.co";
  const SUPABASE_KEY = "sb_publishable_fRTZCnNd0jZIqnwGtuzL8w_mxMpBbw-";
  const cloud = window.supabase?.createClient(SUPABASE_URL, SUPABASE_KEY);
  if (!cloud) return;

  let user = null;
  let lastSaved = "";
  let syncTimer = null;  let lastCloudUpdatedAt = "";

  async function waitForApp() {
    for (let attempt = 0; attempt < 40 && !window.wishnestApp; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return window.wishnestApp;
  }

  const style = document.createElement("style");
  style.textContent = `
    .account-button{display:inline-flex;align-items:center;gap:7px;min-height:38px;padding:0 12px;border:1px solid var(--line);border-radius:12px;color:var(--ink);background:rgba(255,253,249,.72);font-size:11px;font-weight:800}
    .account-button.is-signed-in{color:#286246;background:#eef8f0}
    .account-button:hover{border-color:rgba(104,82,130,.36)}
    .auth-backdrop{position:fixed;inset:0;z-index:30;display:grid;place-items:center;padding:20px;background:rgba(37,31,41,.48);backdrop-filter:blur(7px)}
    .auth-panel{width:min(100%,420px);padding:28px;border-radius:24px;background:var(--surface);box-shadow:0 30px 80px rgba(25,19,30,.23)}
    .auth-panel h2{margin:5px 0 7px;font-family:Georgia,serif;font-size:31px;font-weight:400;letter-spacing:-.045em}
    .auth-panel p{margin:0 0 20px;color:var(--muted);font-size:12px;line-height:1.5}.auth-field{display:grid;gap:7px;margin:12px 0}.auth-field label{font-size:11px;font-weight:800}.auth-field input{height:43px;padding:0 12px;border:1px solid var(--line);border-radius:11px;font-size:13px}.auth-actions{display:flex;gap:8px;margin-top:17px}.auth-actions button{flex:1}.auth-message{min-height:18px;margin-top:11px;color:var(--plum);font-size:11px}.auth-close{float:right;width:32px;height:32px;border:1px solid var(--line);border-radius:10px;background:transparent;color:var(--muted);font-size:17px}
    @media(max-width:680px){.account-button{width:38px;justify-content:center;padding:0}.account-button span{display:none}.auth-panel{padding:22px 18px;border-radius:22px}}
  `;
  document.head.appendChild(style);

  const button = document.createElement("button");
  button.className = "account-button";
  button.type = "button";
  button.innerHTML = "<b>Y</b><span>Account</span>";
  document.querySelector(".topbar-actions")?.prepend(button);  const avatar = document.querySelector(".avatar");  if (avatar) {    avatar.setAttribute("role", "button");    avatar.setAttribute("tabindex", "0");    avatar.setAttribute("aria-label", "Account");    avatar.title = "Account";    avatar.addEventListener("click", () => button.click());  }

  const backdrop = document.createElement("div");
  backdrop.className = "auth-backdrop";
  backdrop.hidden = true;
  backdrop.innerHTML = `
    <section class="auth-panel" role="dialog" aria-modal="true" aria-labelledby="authTitle">
      <button class="auth-close" type="button" aria-label="Close">×</button>
      <p class="eyebrow">Wishnest sync</p><h2 id="authTitle">Keep your wishes with you.</h2>
      <p id="authCopy">Create an account to see the same wishlist, gift cards, and orders on your computer and phone.</p>
      <form id="authForm"><div class="auth-field"><label>Email</label><input id="authEmail" type="email" autocomplete="email" required placeholder="you@example.com" /></div><div class="auth-field"><label>Password</label><input id="authPassword" type="password" autocomplete="current-password" minlength="6" required placeholder="At least 6 characters" /></div><div class="auth-actions"><button class="button button-outline" id="authMode" type="button">Create account</button><button class="button button-plum" type="submit">Log in</button></div><div class="auth-message" id="authMessage"></div></form>
    </section>`;
  document.body.appendChild(backdrop);

  const form = backdrop.querySelector("#authForm");
  const modeButton = backdrop.querySelector("#authMode");
  const submitButton = form.querySelector("[type=submit]");
  const message = backdrop.querySelector("#authMessage");
  let signupMode = false;
  const showMessage = (text, good = false) => { message.textContent = text; message.style.color = good ? "#286246" : "var(--plum)"; };
  const open = () => { backdrop.hidden = false; backdrop.querySelector("#authEmail").focus(); };
  const close = () => { backdrop.hidden = true; };
  const updateButton = () => { button.classList.toggle("is-signed-in", Boolean(user)); button.innerHTML = user ? `<b>✓</b><span>${user.email.split("@")[0]}</span>` : "<b>Y</b><span>Account</span>"; };

  async function saveCloud() {
    const app = await waitForApp();
    if (!user || !app) return;
    const data = app.getState();
    const signature = JSON.stringify(data);
    if (signature === lastSaved) return;
    const savedAt = new Date().toISOString();    const { error } = await cloud.from("wishnest_data").upsert({ user_id: user.id, data, updated_at: savedAt });
    if (!error) { lastSaved = signature; lastCloudUpdatedAt = savedAt; }
  }

  async function loadCloud() {
    const app = await waitForApp();
    if (!user || !app) return;
    const { data, error } = await cloud.from("wishnest_data").select("data,updated_at").eq("user_id", user.id).maybeSingle();
    if (error) { showMessage("Could not load your cloud data."); return; }
    if (data?.data) { app.setState(data.data); lastSaved = JSON.stringify(data.data); lastCloudUpdatedAt = data.updated_at || ""; }
    else await saveCloud();
  }

  async function refreshCloud() {
    const app = await waitForApp();
    if (!user || !app) return;
    const { data } = await cloud.from("wishnest_data").select("data,updated_at").eq("user_id", user.id).maybeSingle();
    if (!data?.data) return;    const remoteUpdatedAt = data.updated_at || "";    if (remoteUpdatedAt && lastCloudUpdatedAt && remoteUpdatedAt <= lastCloudUpdatedAt) return;
    const remoteSignature = JSON.stringify(data.data);
    if (remoteSignature !== lastSaved && document.visibilityState === "visible") { app.setState(data.data); lastSaved = remoteSignature; }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    submitButton.disabled = true;
    const email = form.querySelector("#authEmail").value.trim();
    const password = form.querySelector("#authPassword").value;
    const result = signupMode ? await cloud.auth.signUp({ email, password, options: { emailRedirectTo: "https://miaapotheker-creator.github.io/wishnest/" } }) : await cloud.auth.signInWithPassword({ email, password });
    submitButton.disabled = false;
    if (result.error) { showMessage(result.error.message); return; }
    if (signupMode && !result.data.session) { showMessage("Check your email to confirm your account.", true); return; }
    close();
  });

  modeButton.addEventListener("click", () => { signupMode = !signupMode; modeButton.textContent = signupMode ? "Back to login" : "Create account"; submitButton.textContent = signupMode ? "Sign up" : "Log in"; backdrop.querySelector("#authTitle").textContent = signupMode ? "Create your Wishnest account." : "Keep your wishes with you."; });
  button.addEventListener("click", async () => { if (user) { await cloud.auth.signOut(); showMessage("Signed out."); } else open(); });
  backdrop.querySelector(".auth-close").addEventListener("click", close);
  backdrop.addEventListener("click", (event) => { if (event.target === backdrop) close(); });

  cloud.auth.onAuthStateChange(async (_event, session) => { user = session?.user || null; updateButton(); if (user) { await loadCloud(); clearInterval(syncTimer); syncTimer = setInterval(refreshCloud, 4000); } else { clearInterval(syncTimer); lastSaved = ""; lastCloudUpdatedAt = ""; } });
  window.wishnestCloud = { queue: saveCloud };
  window.setInterval(saveCloud, 1800);
})();
