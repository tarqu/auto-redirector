{\rtf1\ansi\ansicpg1254\cocoartf2822
\cocoatextscaling0\cocoaplatform0{\fonttbl\f0\fswiss\fcharset0 Helvetica;}
{\colortbl;\red255\green255\blue255;}
{\*\expandedcolortbl;;}
\paperw11900\paperh16840\margl1440\margr1440\vieww11520\viewh8400\viewkind0
\pard\tx720\tx1440\tx2160\tx2880\tx3600\tx4320\tx5040\tx5760\tx6480\tx7200\tx7920\tx8640\pardirnatural\partightenfactor0

\f0\fs24 \cf0 import express from "express";\
\
const SHOP = process.env.SHOP_DOMAIN;         // \'f6rn: "magazan.myshopify.com"\
const TOKEN = process.env.ADMIN_TOKEN;        // Admin API access token\
const ALLOW = (process.env.ALLOW_ORIGIN || "*")\
  .split(",").map(s=>s.trim()).filter(Boolean);\
const API = (p) => `https://$\{SHOP\}/admin/api/2024-07$\{p\}`;\
\
// ---- utils ----\
function trSlugify(s="")\{\
  return s.toLowerCase()\
    .replaceAll("\uc0\u305 ","i").replaceAll("\u287 ","g").replaceAll("\u351 ","s")\
    .replaceAll("\'e7","c").replaceAll("\'f6","o").replaceAll("\'fc","u")\
    .normalize("NFKD").replace(/[^\\w\\s-]/g,"").trim()\
    .replace(/\\s+/g,"-").replace(/-+/g,"-");\
\}\
function lev(a,b)\{\
  const m=a.length,n=b.length, dp=Array.from(\{length:m+1\},()=>Array(n+1).fill(0));\
  for(let i=0;i<=m;i++) dp[i][0]=i;\
  for(let j=0;j<=n;j++) dp[0][j]=j;\
  for(let i=1;i<=m;i++) for(let j=1;j<=n;j++)\{\
    const cost = a[i-1]===b[j-1]?0:1;\
    dp[i][j]=Math.min(dp[i-1][j]+1, dp[i][j-1]+1, dp[i-1][j-1]+cost);\
  \}\
  return dp[m][n];\
\}\
const sim = (a,b)=> 1 - lev(a,b)/Math.max(a.length,b.length,1);\
\
// ---- Shopify helpers ----\
async function fetchAllProducts()\{\
  let url = API(`/products.json?limit=250&fields=handle,title,id,variants`);\
  const out = [];\
  while (url)\{\
    const r = await fetch(url,\{ headers:\{ "X-Shopify-Access-Token": TOKEN \}\});\
    if(!r.ok) throw new Error(await r.text());\
    const data = await r.json();\
    out.push(...(data.products||[]).map(p=>(\{\
      handle: p.handle,\
      title: p.title,\
      sku: (p.variants?.[0]?.sku || "").toString().toLowerCase()\
    \})));\
    const link = r.headers.get("link")||"";\
    const m = link.match(/<([^>]+)>;\\s*rel="next"/);\
    url = m ? m[1] : null;\
  \}\
  return out;\
\}\
async function createRedirect(from,to)\{\
  const body = \{ redirect: \{ path: from, target: to \} \};\
  const r = await fetch(API(`/redirects.json`), \{\
    method:"POST",\
    headers:\{\
      "X-Shopify-Access-Token": TOKEN,\
      "Content-Type":"application/json"\
    \},\
    body: JSON.stringify(body)\
  \});\
  if (r.status === 422) return \{ ok:true, note:"exists" \};\
  if (!r.ok) return \{ ok:false, err: await r.text() \};\
  return \{ ok:true \};\
\}\
\
// ---- cache ----\
let products=[], lastLoad=0;\
async function ensureProducts()\{\
  const now = Date.now();\
  if (!products.length || now-lastLoad>10*60*1000)\{\
    products = await fetchAllProducts();\
    lastLoad = now;\
  \}\
\}\
\
// ---- match ----\
function bestMatch(oldSlug)\{\
  let best = \{ p:null, score:0 \};\
  for (const p of products)\{\
    if (oldSlug === p.handle) return \{ p, score:1.0 \};\
    if (oldSlug === trSlugify(p.title)) return \{ p, score:0.96 \};\
    const s = sim(oldSlug, p.handle);\
    if (s > best.score) best = \{ p, score:s \};\
  \}\
  return best;\
\}\
\
// ---- server ----\
const app = express();\
app.use(express.json());\
\
// CORS (404 sayfas\uc0\u305 ndan gelecek istekler i\'e7in)\
app.use((req,res,next)=>\{\
  const origin = req.headers.origin || "";\
  if (ALLOW.includes("*") || ALLOW.includes(origin)) \{\
    res.setHeader("Access-Control-Allow-Origin", origin || "*");\
  \}\
  res.setHeader("Access-Control-Allow-Headers", "content-type");\
  res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS");\
  if (req.method === "OPTIONS") return res.status(204).end();\
  next();\
\});\
\
app.get("/", (_,res)=>res.send("OK"));\
\
app.post("/collect-404", async (req,res)=>\{\
  try\{\
    await ensureProducts();\
    const oldPath = (req.body?.path || "").trim();\
\
    // /urun/... veya /tr/urun/... yakala\
    const m = oldPath.match(/^\\/(?:(?<loc>[a-z]\{2\})\\/)?urun\\/([^/?#]+)/);\
    if (!m) return res.json(\{ skipped:true \});\
\
    const loc = m.groups?.loc ? `/$\{m.groups.loc\}` : "";\
    const slug = oldPath.split("/").pop();\
\
    const \{ p, score \} = bestMatch(slug);\
    if (!p) return res.json(\{ ok:false, reason:"no_candidate" \});\
\
    if (score >= 0.90)\{\
      const target = `$\{loc\}/products/$\{p.handle\}`;\
      const r = await createRedirect(oldPath, target);\
      return res.json(\{ ok:r.ok, target, score:+score.toFixed(3), note:r.note \});\
    \} else \{\
      return res.json(\{ queued:true, candidate:`$\{loc\}/products/$\{p.handle\}`, score:+score.toFixed(3) \});\
    \}\
  \} catch(e)\{\
    res.status(500).json(\{ ok:false, error:e.message \});\
  \}\
\});\
\
const PORT = process.env.PORT || 3000;\
app.listen(PORT, ()=> console.log("auto-redirector up on", PORT));\
}