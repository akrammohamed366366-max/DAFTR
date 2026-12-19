import{A as e,R as t}from"./index-BPNCCc1F.js";import{i as n,n as r,r as i,t as a}from"./esm-CIvpbxaR.js";function o(e){return e.replace(/&/g,`&amp;`).replace(/</g,`&lt;`).replace(/>/g,`&gt;`).replace(/"/g,`&quot;`).replace(/'/g,`&#39;`)}function s(){let e=new Date;return`${e.getFullYear()}-${String(e.getMonth()+1).padStart(2,`0`)}-${String(e.getDate()).padStart(2,`0`)}-${Date.now()}`}async function c(e){let t=await r.writeFile({path:e.filename,data:e.html,directory:i.Cache,encoding:n.UTF8,recursive:!0});await a.share({title:e.title,text:e.text,url:t.uri,dialogTitle:e.title})}function l(e){let t=e.lang===`ar`?`rtl`:`ltr`,n=e.receiptWidth?`@page { size: 80mm auto; margin: 4mm; }`:`@page { size: A4; margin: 14mm; }`,r=e.receiptWidth?`72mm`:`100%`;return`<!DOCTYPE html>
<html lang="${e.lang}" dir="${t}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${o(e.title)}</title>
<style>
  ${n}
  * { box-sizing: border-box; }
  body {
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #FFFFFF;
    color: #000000;
    margin: 0 auto;
    padding: ${e.receiptWidth?`8px`:`16px`};
    max-width: ${r};
    font-size: ${e.receiptWidth?`11px`:`13px`};
    line-height: 1.45;
  }
  .header { border-bottom: 1px solid #000000; padding-bottom: 8px; margin-bottom: 12px; }
  .header-center { text-align: center; }
  .shop-name { font-size: ${e.receiptWidth?`16px`:`18px`}; font-weight: 700; }
  .doc-title { font-size: ${e.receiptWidth?`12px`:`14px`}; font-weight: 600; margin-top: 2px; }
  .meta { font-size: 11px; margin-top: 2px; font-variant-numeric: tabular-nums; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #000000; padding: ${e.receiptWidth?`4px`:`6px 8px`}; text-align: start; font-variant-numeric: tabular-nums; }
  th { background: #F5F5F5; font-weight: 600; font-size: ${e.receiptWidth?`10px`:`12px`}; }
  .num { text-align: end; white-space: nowrap; }
  .center { text-align: center; }
  .section-title { font-size: 12px; font-weight: 700; margin: 14px 0 4px; }
  .total-row { border-top: 1px solid #000000; margin-top: 8px; padding-top: 6px; display: flex; justify-content: space-between; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .info-lines { font-size: 11px; margin-bottom: 8px; }
</style>
</head>
<body>
${e.bodyHtml}
</body>
</html>`}function u(){typeof document<`u`&&delete document.body.dataset.printMode,window.print()}function d(){if(typeof document<`u`){document.body.dataset.printMode=`receipt`;let e=()=>{delete document.body.dataset.printMode,window.removeEventListener(`afterprint`,e)};window.addEventListener(`afterprint`,e),setTimeout(e,3e3)}window.print()}function f(){return t.isNativePlatform()?!0:typeof navigator<`u`&&typeof navigator.share==`function`}async function p(e,n){if(t.isNativePlatform())try{await a.share({title:e,text:n,dialogTitle:e})}catch{}else if(f())try{await navigator.share({title:e,text:n})}catch{}}function m(e){return`https://wa.me/?text=${encodeURIComponent(e)}`}async function h(e){if(!t.isNativePlatform()){u();return}let n=e.rows.map(e=>`<tr><td>${o(e.label)}</td><td class="num">${o(e.value)}</td></tr>`).join(``),r=e.extraLines&&e.extraLines.length>0?`<table><tbody>${e.extraLines.map(e=>`<tr><td>${o(e.label)}</td><td class="num">${o(e.value)}</td></tr>`).join(``)}</tbody></table>`:``,i=e.topProducts&&e.topProducts.length>0&&e.topProductsTitle?`<div class="section-title">${o(e.topProductsTitle)}</div>
         <table>
           <tbody>
             ${e.topProducts.map((e,t)=>`<tr>
                   <td class="center" style="width:28px">${t+1}</td>
                   <td>${o(e.name)}</td>
                   <td class="num">${o(e.qtyText)}</td>
                   <td class="num">${o(e.totalText)}</td>
                 </tr>`).join(``)}
           </tbody>
         </table>`:``,a=l({title:e.periodTitle,lang:e.lang,bodyHtml:`
      <div class="header">
        <div class="shop-name">${o(e.shopName)}</div>
        <div class="doc-title">${o(e.periodTitle)}</div>
        <div class="meta">${o(e.printDateLabel)} ${o(e.printDate)}</div>
      </div>
      <table>
        <tbody>${n}</tbody>
      </table>
      ${r}
      ${i}
    `});try{await c({filename:`report-${s()}.html`,title:e.periodTitle,text:e.textSummary,html:a})}catch{}}async function g(e){if(!t.isNativePlatform()){u();return}let n=e.entries.map(e=>`<tr>
        <td>
          <div>${o(e.typeLabel)}</div>
          <div class="meta">${o(e.dateStr)}</div>
        </td>
        <td class="num">
          <div><strong>${o(e.amountText)}</strong></div>
          <div class="meta">${o(e.runningBalanceText)}</div>
        </td>
      </tr>`).join(``),r=l({title:`${e.ledgerTitle}: ${e.partyName}`,lang:e.lang,bodyHtml:`
      <div class="header">
        <div class="shop-name">${o(e.shopName)}</div>
        <div class="doc-title">${o(e.ledgerTitle)}: ${o(e.partyName)}${e.partyPhone?` • ${o(e.partyPhone)}`:``}</div>
        <div class="meta"><strong>${o(e.balanceLabel)} ${o(e.balanceText)}</strong></div>
        <div class="meta">${o(e.printDateLabel)} ${o(e.printDate)}</div>
      </div>
      <table>
        <tbody>${n}</tbody>
      </table>
    `});try{await c({filename:`ledger-${s()}.html`,title:`${e.ledgerTitle}: ${e.partyName}`,text:e.textSummary,html:r})}catch{}}async function _(n){if(!t.isNativePlatform()){d();return}let r=new Date(n.timestampMs),i=`${r.getFullYear()}-${String(r.getMonth()+1).padStart(2,`0`)}-${String(r.getDate()).padStart(2,`0`)} ${r.toLocaleTimeString(n.lang===`ar`?`ar-EG-u-nu-latn`:`en-US`,{hour:`2-digit`,minute:`2-digit`})}`,a=n.items.map(t=>`<tr>
        <td>${o(t.name)}</td>
        <td class="center">${o(n.formatNum(t.qty))}</td>
        <td class="num">${o(n.formatNum(e(t.price,t.qty)))}</td>
      </tr>`).join(``),u=l({title:n.receiptTitle,lang:n.lang,receiptWidth:!0,bodyHtml:`
      <div class="header header-center">
        <div class="shop-name">${o(n.shopName)}</div>
        <div class="doc-title">${o(n.receiptTitle)}</div>
        <div class="meta">${o(i)}</div>
      </div>
      <div class="info-lines">
        <div>${o(n.paymentLabel)}</div>
        ${n.partyName?`<div>${o(n.customerLabel)} ${o(n.partyName)}</div>`:``}
      </div>
      <table>
        <thead>
          <tr>
            <th>${o(n.colItem)}</th>
            <th class="center">${o(n.colQty)}</th>
            <th class="num">${o(n.colTotal)}</th>
          </tr>
        </thead>
        <tbody>${a}</tbody>
      </table>
      <div class="total-row">
        <span>${o(n.grandTotalLabel)}</span>
        <span>${o(n.formatNum(n.total))} ${o(n.currency)}</span>
      </div>
    `});try{await c({filename:`receipt-${s()}.html`,title:n.receiptTitle,text:`${n.shopName} — ${n.receiptTitle}: ${n.formatNum(n.total)} ${n.currency}`,html:u})}catch{}}export{h as a,_ as i,f as n,p as o,g as r,m as t};