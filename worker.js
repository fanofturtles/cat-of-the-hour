export default {
  async scheduled(event, env, ctx) {
    const result = await updateCat(env);
    console.log(result);
  },

  async fetch(request, env, ctx) {
    return new Response("Cat-of-the-hour runs on an hourly schedule.", {
      status: 200,
    });
  },
};

async function updateCat(env) {
  const OWNER = "fanofturtles";
  const REPO = "cat-of-the-hour";
  const PATH = "cat.json";
  const BRANCH = "main";

  // 1. Fetch a medium-sized random cat from TheCatAPI so it fits cleanly in cat.json
  const catApiEndpoint = ["https://", "api.", "thecatapi", ".com", "/v1/images/search?size=med"].join("");
  const catRes = await fetch(catApiEndpoint, {
    headers: {
      "x-api-key": "DEMO-API-KEY",
    },
  });
  if (!catRes.ok) return `Failed to fetch from TheCatAPI: ${catRes.status}`;

  const data = await catRes.json();
  const cat = data[0];
  if (!cat || !cat.url) return "No cat image returned from TheCatAPI";

  // 2. Download the actual image bytes on Cloudflare's server
  const imgRes = await fetch(cat.url);
  if (!imgRes.ok) return `Failed to download image bytes: ${imgRes.status}`;

  const mimeType = imgRes.headers.get("content-type") || "image/jpeg";
  const imgBuffer = await imgRes.arrayBuffer();
  const imgBytes = new Uint8Array(imgBuffer);

  // Convert image bytes to Base64 in chunks to avoid call-stack limits
  let binary = "";
  const chunkSize = 8192;
  for (let i = 0; i < imgBytes.length; i += chunkSize) {
    binary += String.fromCharCode(...imgBytes.subarray(i, i + chunkSize));
  }
  const base64Image = btoa(binary);
  const dataUrl = `data:${mimeType};base64,${base64Image}`;

  const tags = Array.isArray(cat.breeds)
    ? cat.breeds.map((b) => b.name.toLowerCase())
    : [];

  const newCat = {
    id: String(cat.id),
    tags: tags,
    created_at: new Date().toISOString(),
    url: cat.url,
    data_url: dataUrl,
    mimetype: mimeType,
  };

  // 3. Get existing cat.json SHA from GitHub
  const ghApi = ["https://", "api.", "github", ".com"].join("");
  const ghUrl = `${ghApi}/repos/${OWNER}/${REPO}/contents/${PATH}`;
  const headers = {
    Authorization: `Bearer ${env.GH_TOKEN}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "Cloudflare-CatBot",
  };

  let sha;
  const getRes = await fetch(`${ghUrl}?ref=${BRANCH}`, { headers });
  if (getRes.ok) {
    const fileData = await getRes.json();
    sha = fileData.sha;
  }

  // 4. Encode JSON safely in chunks and commit to GitHub
  const jsonString = JSON.stringify(newCat);
  const utf8Bytes = new TextEncoder().encode(jsonString);
  let jsonBinary = "";
  for (let i = 0; i < utf8Bytes.length; i += chunkSize) {
    jsonBinary += String.fromCharCode(...utf8Bytes.subarray(i, i + chunkSize));
  }
  const updatedContent = btoa(jsonBinary);

  const putRes = await fetch(ghUrl, {
    method: "PUT",
    headers,
    body: JSON.stringify({
      message: "Update hourly cat",
      content: updatedContent,
      branch: BRANCH,
      ...(sha ? { sha } : {}),
    }),
  });

  if (putRes.ok) {
    return `Success! Updated cat.json with cat ${cat.id}`;
  } else {
    const err = await putRes.text();
    return `GitHub Error (${putRes.status}): ${err}`;
  }
}
