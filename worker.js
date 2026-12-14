export default {
  async scheduled(event, env, ctx) {
    const result = await updateCat(env);
    console.log(result);
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Handle direct file download requests
    if (url.searchParams.has("download")) {
      const targetUrl = url.searchParams.get("url");
      const filename = url.searchParams.get("filename") || "cat.jpg";

      if (!targetUrl) {
        return new Response("Missing image URL", { status: 400 });
      }

      const imgRes = await fetch(targetUrl);
      if (!imgRes.ok) {
        return new Response("Failed to fetch image", { status: 502 });
      }

      const headers = new Headers(imgRes.headers);
      headers.set("Content-Disposition", `attachment; filename="${filename}"`);
      headers.set("Access-Control-Allow-Origin", "*");

      return new Response(imgRes.body, {
        status: 200,
        headers,
      });
    }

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

  // 1. Fetch random cat metadata from TheCatAPI
  const catApiEndpoint = ["https://", "api.", "thecatapi", ".com", "/v1/images/search"].join("");
  const catRes = await fetch(catApiEndpoint, {
    headers: {
      "x-api-key": "DEMO-API-KEY",
    },
  });
  if (!catRes.ok) return `Failed to fetch from TheCatAPI: ${catRes.status}`;

  const data = await catRes.json();
  const cat = data[0];
  if (!cat || !cat.url) return "No cat image returned from TheCatAPI";

  // Detect mimetype from the file extension (.jpg, .png, .gif, .webp)
  const ext = cat.url.split(".").pop().split("?")[0].toLowerCase();
  const mimeMap = {
    png: "image/png",
    gif: "image/gif",
    webp: "image/webp",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
  };

  // Extract breed names into tags if available
  const tags = Array.isArray(cat.breeds)
    ? cat.breeds.map((b) => b.name.toLowerCase())
    : [];

  const newCat = {
    id: String(cat.id),
    tags: tags,
    created_at: new Date().toISOString(),
    url: cat.url,
    mimetype: mimeMap[ext] || "image/jpeg",
  };

  // 2. Get existing cat.json SHA from GitHub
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

  // 3. Encode and commit immediately
  const jsonString = JSON.stringify(newCat, null, 2);
  const utf8Bytes = new TextEncoder().encode(jsonString);
  const updatedContent = btoa(String.fromCharCode(...utf8Bytes));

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
