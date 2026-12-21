// The team server's own small pages: the invite link's, the sign-in page,
// and a person's account. Each runs its own inline script, posting to the
// server, under a CSP of its own (PAGES_CSP).

// The team server's own small pages: each its own inline script, posting to the server, under a CSP of its own.
export const PAGES_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'";
const STYLE = `<style>body{font:16px system-ui;max-width:34em;margin:12vh auto;padding:0 16px}label{display:block;margin:12px 0 4px}input{font:inherit;width:100%;box-sizing:border-box;padding:6px 8px}button{font:inherit;padding:6px 16px;margin-top:16px}label.show{display:flex;gap:6px;align-items:center;margin-top:8px}label.show input{width:auto}pre{white-space:pre-wrap;background:#eee;padding:12px}#say{min-height:1.4em}</style>`;
// A box that shows the page's passwords as text, so a person sees what they typed.
const SHOW = `<label class=show><input type=checkbox id=show> Show password</label>`;
const page = (title, body, script) => `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>${title}</title>${STYLE}<body>${body}<script>(() => {
  const say = (t) => { document.getElementById("say").textContent = t; };
  const post = async (path, body) => { const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return { ok: res.ok, body: await res.json().catch(() => ({})) }; };
  // Show password: every password field shows what it holds, such as a character a keyboard's dead key changed.
  const show = document.getElementById("show");
  if (show) show.onchange = () => document.querySelectorAll("input[data-pw]").forEach((i) => { i.type = show.checked ? "text" : "password"; });
${script}
})();</script>`;

/** The invite link's page: the person chooses a password, and joins when they press Join, so a mail scanner that opens the link does not use it up. */
export const JOIN_PAGE = page("Join", `<h1>Join the asks</h1><p>Choose a password. You sign in with your name and it, from any browser.</p>
<form id=f><label for=pw>Password, at least 12 characters</label><input id=pw name=password type=password data-pw autocomplete=new-password minlength=12 required>
<label for=pw2>The same again</label><input id=pw2 type=password data-pw autocomplete=new-password required>${SHOW}<button>Join</button></form><p id=say></p><pre id=kit hidden></pre>`, `
  const code = location.hash.slice(1); history.replaceState(null, "", location.pathname);
  const f = document.getElementById("f");
  if (!code) { f.hidden = true; return say("This link has no code. Open the whole link you were sent."); }
  f.onsubmit = async (e) => {
    e.preventDefault();
    const pw = document.getElementById("pw").value;
    if (pw !== document.getElementById("pw2").value) return say("The two passwords differ.");
    const { ok, body } = await post("/__team/join", { code, password: pw });
    if (!ok) return say(body.error || "That did not work. Ask for a new link.");
    f.hidden = true;
    document.querySelector("h1").textContent = "You are in, " + body.name;
    if (body.client) { say("Sign in again from any browser with your name, " + body.name + ", and your password."); return setTimeout(() => location.assign("/"), 1500); }
    say("Sign in from any browser with your name, " + body.name + ", and your password. For your kit, keep this token in the variable your project's teamServer.tokenEnv names (WF_TEAM_TOKEN), such as in a gitignored .env. It is shown once; your account page makes a new one.");
    const kit = document.getElementById("kit"); kit.hidden = false; kit.textContent = body.token;
    const asks = document.createElement("a"); asks.href = "/"; asks.textContent = "Go to your asks"; document.body.append(asks);
  };`);

/** The sign-in page, shown in place of any page asked for while signed out; it goes on to that page once signed in. */
export const SIGN_IN_PAGE = page("Sign in", `<h1>Sign in</h1><form id=f><label for=n>Name</label><input id=n name=name autocomplete=username required>
<label for=pw>Password</label><input id=pw name=password type=password data-pw autocomplete=current-password required>${SHOW}<button>Sign in</button></form><p id=say></p>
<p style="color:#666">New here? Open the invite link you were sent. Forgot your password? Ask an admin for a new link.</p>`, `
  document.getElementById("f").onsubmit = async (e) => {
    e.preventDefault();
    const { ok, body } = await post("/__team/login", { name: document.getElementById("n").value.trim(), password: document.getElementById("pw").value });
    if (!ok) return say(body.error || "That did not work.");
    location.reload();
  };`);

/** A person's account: who they are, a new kit token, and signing this browser out. */
export const accountPage = (who) => page("Account", `<h1>${who.name.replace(/[^A-Za-z0-9._-]/g, "")}</h1><p>${who.client ? "client" : who.role.replace(/[^a-z-]/g, "")}</p>
${who.client ? "" : `<form id=tok><label for=pw>A new kit token: your password</label><input id=pw type=password data-pw autocomplete=current-password required>${SHOW}<button>Make a new kit token</button></form><pre id=kit hidden></pre>`}<p id=say></p>
<p>Your settings, the look, what you show, your inbox's filters, and what you are told of, are in the ⋯ menu of any page or your inbox, and follow you to any browser.</p>
<button id=out>Sign out of this browser</button> <button id=all>Sign out of every browser</button> <a href="/">Your asks</a>`, `
  const tok = document.getElementById("tok");
  if (tok) tok.onsubmit = async (e) => {
    e.preventDefault();
    const { ok, body } = await post("/__team/token", { password: document.getElementById("pw").value });
    if (!ok) return say(body.error || "That did not work.");
    tok.hidden = true;
    const kit = document.getElementById("kit"); kit.hidden = false; kit.textContent = body.token;
    say("Put it in your WF_TEAM_TOKEN. It is shown once. The token before stops, and every other browser of yours is signed out.");
  };
  document.getElementById("out").onclick = async () => { await post("/__team/logout", {}); location.assign("/"); };
  document.getElementById("all").onclick = async () => { await post("/__team/logout", { all: true }); location.assign("/"); };`);
