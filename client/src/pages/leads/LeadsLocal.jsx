import { PageHead } from '../../ui.jsx';
import { useTitle } from '../../hooks.js';
export default function LeadsLocal() {
  useTitle('Lead Intelligence');
  return (<><PageHead title="Lead Intelligence" sub="Needs the server deployment" />
    <div className="card"><div className="card-b"><p><b>This GitHub Pages demo runs entirely in your browser, so it cannot run real lead research.</b></p>
      <p>Lead discovery needs a server to hold provider API keys securely (Brave Search, Hunter, Anthropic), to fetch public websites (browsers block that), and to enforce rate limits and budgets. Putting those keys in browser code would expose them to anyone.</p>
      <p>Deploy the Node server (see README → Deploy) with the keys set, and this module becomes fully functional. Nothing is simulated here.</p></div></div></>);
}
