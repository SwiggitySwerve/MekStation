/**
 * Styling for the generated offline review.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { GALLERY_SHEET } from './reviewLayout';

const { width, height, cell } = GALLERY_SHEET;

export const REVIEW_STYLES = `
:root {
  color-scheme:dark;
  font:16px/1.45 system-ui,sans-serif;
  background:#0e141c;
  color:#e6eef6;
  --muted:#b6c7d8;
  --line:#354658;
  --signal:#91e5ed;
  --alert:#ffcf90;
}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{max-width:1480px;margin:auto;padding:clamp(12px,2vw,28px);overflow-wrap:anywhere}
h1,h2,h3,p,ul{margin:0}
h1{font-size:1.45rem}h2{font-size:1.4rem}h3{font-size:1.05rem}
p,label,.numbers,.totals{color:var(--muted);font-size:.9rem}
header,.identity,.step,.actions,.numbers,.totals,.keys{display:flex;align-items:center;gap:8px 16px;flex-wrap:wrap}
header,.identity{justify-content:flex-start}
#count,#evidence{margin-left:auto}
#count,a,summary{color:var(--signal)}
summary,button,select{cursor:pointer}
:focus-visible{outline:3px solid var(--signal);outline-offset:3px}
.totals,.numbers,output,table{font-variant-numeric:tabular-nums}
.totals{gap:3px 16px;margin-top:9px;color:#e1ebf5;font-weight:550}
.scope{margin-top:4px}
nav,.settings,.workspace{display:grid;gap:12px}
nav{grid-template-columns:1fr minmax(17rem,1fr) 1.3fr auto;align-items:end;margin:18px 0;padding-bottom:16px;border-bottom:1px solid var(--line)}
label,.workspace>*,.settings>*{min-width:0}
input,select,button{font:inherit;font-size:.94rem;min-height:44px;border-radius:7px;padding:8px 11px;border:1px solid #506177;background:#18212c;color:#f3f8fd}
input::placeholder{color:#a9bacd}
input,select{display:block;width:100%;margin-top:4px}
button{font-weight:580}
button:hover:enabled{border-color:var(--signal)}
button[aria-pressed=true]{background:var(--signal);border-color:var(--signal);color:#0b1b25}
:disabled{color:#899caf;cursor:default}
.step,.actions{gap:8px;flex-wrap:nowrap}
.step button,.actions button{flex:1 0 auto}
#badge{background:#362a1d;color:var(--alert);border-radius:6px;padding:3px 9px;font-size:.87rem;font-weight:600}
#badge.clear{color:#92e8ca;background:#163428}
#info,.identity a{font-size:.91rem}
#info{color:var(--muted)}
.workspace{grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:22px;margin-top:14px}
.workspace:has(#original:not([hidden])){grid-template-columns:minmax(0,1.65fr) minmax(0,1fr)}
.workspace:has(#zoom.full),.workspace:has(#note:not([hidden])){grid-template-columns:1fr}
.settings{grid-template-columns:1.1fr 1.12fr .78fr;gap:8px}
.settings select{padding-inline:7px}
.actions{margin:10px 0;align-items:stretch}
#focus-panel{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:10px 0}
#focused{color:var(--signal);font-size:.9rem;font-weight:600}
#reset-focus{flex:none}
#flip{flex:2;color:var(--signal);border-color:#60aab8}
#flip[aria-pressed=true]{color:#0e212a}
kbd{font:inherit;font-size:.85rem;border:1px solid currentColor;border-radius:4px;padding:0 5px}
.canvas{display:grid;grid-template-columns:minmax(0,1fr);border-radius:9px;background:#18212c;padding:8px 0}
.canvas:has(#original:not([hidden])){grid-template-columns:repeat(2,minmax(0,1fr));column-gap:4px}
.canvas output{display:block;font-size:.94rem;font-weight:650;color:var(--signal);text-align:center}
.canvas a{display:block;position:relative;width:min(100%,500px);margin:0 auto;overflow:hidden;cursor:zoom-in;aspect-ratio:${cell.width}/${cell.height}}
#artist-crop{display:block;width:100%;height:auto}
#zoom img{position:absolute;display:block;max-width:none;height:auto}
#zoom.full{width:100%;aspect-ratio:${width}/${height}}
#zoom.full img{position:static;width:100%}
.tip,#units{font-size:.84rem;margin-top:6px}
#note{background:#18212c;border-radius:8px;padding:12px}
.numbers{gap:6px 12px}
#fit{color:#f3f8fd;font-size:1rem}
#stock-findings{margin-top:10px;padding:10px 12px;background:#192531;border-radius:6px}
#stock-findings h3{font-size:.94rem}
#stock-findings p{font-size:.88rem;margin-top:3px}
#stock-findings strong{color:var(--alert)}
#stock-findings details{margin:0;font-size:.9rem}
#stock-findings p+details,#stock-findings details h3{margin-top:8px}
#stock-findings details[open] summary{color:#dfedf9}
#flags{list-style:none;display:grid;gap:4px;background:#30261e;border-left:3px solid #f6bb73;color:#ffdbab;padding:10px 12px;margin-top:10px;font-size:.93rem;border-radius:0 6px 6px 0}
#measurements,details{margin-top:16px}
.scroll{overflow:auto;margin-top:10px;max-height:26rem}
table{border-collapse:collapse;width:100%;font-size:.85rem;line-height:1.35;text-align:right}
th,td{padding:8px 6px;vertical-align:top;border-bottom:1px solid var(--line)}
td,thead th{white-space:nowrap}
th:first-child{min-width:8.5rem;text-align:left}
thead th{position:sticky;top:0;background:#1d2936;color:#d8e6f3}
tbody th span,tbody th strong{display:block}
tbody th button{margin-left:6px;min-height:32px;padding:3px 8px;font-size:.85rem;color:var(--signal);border-color:#60aab8}
tbody tr:has(button[aria-pressed=true]){box-shadow:inset 3px 0 var(--signal)}
tbody th span{color:var(--muted);font-weight:400}
tbody th .turn{color:var(--signal);font-weight:650}
tbody th strong{color:var(--alert)}
.flagged{background:#27231f}
#issues{max-height:18rem;overflow:auto;padding:0 1.5rem;margin-top:6px;font:14px/1.65 monospace}
.keys{margin-top:16px;gap:5px;cursor:pointer;font-size:.84rem;width:fit-content;min-height:42px}
.keys input{width:18px;min-height:18px;margin:0 3px 0 0;accent-color:var(--signal)}
@media(max-width:1050px){
  nav{grid-template-columns:1fr minmax(17rem,1fr)}
  .workspace{gap:16px}
  .workspace:has(#original:not([hidden])){grid-template-columns:1fr}
}
@media(max-width:870px){
  body{display:flex;flex-direction:column}
  .totals,.scope{order:1}
  .totals{padding-top:12px;border-top:1px solid var(--line)}
  .workspace{grid-template-columns:1fr}
  #evidence{margin-left:0}
  .canvas a:not(.full){width:min(100%,430px)}
}
@media(max-width:520px){
  nav{grid-template-columns:minmax(0,1fr);gap:7px}
  nav label{display:grid;grid-template-columns:5rem minmax(0,1fr);gap:6px;align-items:center}
  nav input,nav select{margin-top:0;font-size:.87rem;padding-inline:6px}
  .settings{grid-template-columns:1fr 1fr}
  .settings label:first-child{grid-column:1/-1}
  .identity{gap:5px 10px}
  #count{margin-left:0}
  .step button,.actions button{min-width:0;flex:1 1 auto}
  .actions kbd{display:none}
  .actions button{padding:6px;font-size:.87rem}
  .canvas output{font-size:.82rem;padding-inline:3px}
  #info{width:100%}
  .scroll{max-height:none}
  table,tbody{display:block}
  thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  tbody tr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin-bottom:6px}
  tbody th{grid-column:1/-1}
  tbody th button{float:right;min-height:44px;padding-inline:14px}
  tbody td{text-align:left}
  td::before{content:attr(data-label);display:block;text-transform:capitalize;color:var(--muted)}
}
@media(max-width:370px){
  nav label{display:block}
  nav input,nav select{margin-top:3px}
}
`;
