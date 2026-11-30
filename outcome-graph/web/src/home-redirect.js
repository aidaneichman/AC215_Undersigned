// The landing page is for visitors. Someone with an identity (a dev identity locally, a signed-in
// account otherwise) is sent to their desk instead. Runs before the landing page's own script.
import { devUser } from "./team-client.js";
import { onMe } from "./auth.js";

const go = () => { if (!new URLSearchParams(location.search).has("landing")) location.replace("/home"); };
if (devUser()) go();
else onMe((m) => { if (m) go(); });
