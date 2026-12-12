export default {
  async scheduled(event, env, ctx) {
    const result = await updateCat(env);
    console.log(result);
  },

  async fetch(request, env, ctx) {
    return new Response("Cat-of-the-hour runs on a schedule.", {
      status: 200,
    });
  },
};

// Helper to safely convert binary ArrayBuffer to Base64 without stack overflow
function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binary);
}

// Helper to create or update a file in GitHub
async function commitFileToGitHub({ ghApi, owner, repo, path, branch, headers, base64Content, message }) {
  const ghUrl = `${ghApi}/repos/${owner}/${repo}/contents/${path}`;

  let sha;
  const getRes = await fetch(`${ghUrl}?ref=${branch}`, { headers });
  if (getRes.ok) {
    const fileData = await getRes.json();
    sha = fileData.sha;
  }

  return await fetch(ghUrl, {
    method: "PUT",
    headers,
    body: JSON.stringify({
      message,
      content: base64Content,
      branch,
      ...(sha ? { sha } : {}),
    }),
  });
}

async function updateCat(env) {
  const OWNER = "fanofturtles";
  const REPO = "cat-of-the-hour";
  const JSON_PATH = "cat.json";
  const IMG_PATH = "current-cat.jpg";
  const BRANCH = "main";

  // 1. Fetch random cat metadata from CATAAS
  const cataasBase = "https://cataas.com";
  const catRes = await fetch(cataasBase + "/cat?json=true");
  if (!catRes.ok) return `Failed to fetch metadata from CATAAS: ${catRes.status}`;

  const data = await catRes.json();
  const catId = data._id || data.id;

  // 2. Download the actual cat image directly by ID (faster than ?position=center)
  const directCatUrl = `${cataasBase}/cat/${catId}`;
  const imgRes = await fetch(directCatUrl);
  if (!imgRes.ok) return `Failed to download image from CATAAS: ${imgRes.status}`;

  const imgBuffer = await imgRes.arrayBuffer();
  const imgBase64 = arrayBufferToBase64(imgBuffer);

  const ghApi = "https://github.com";
  const headers = {
    Authorization: `Bearer ${env.GH_TOKEN}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "Cloudflare-CatBot",
  };

  // 3. Upload current-cat.jpg to GitHub first so it is ready before cat.json updates
  const imgPutRes = await commitFileToGitHub({
    ghApi,
    owner: OWNER,
    repo: REPO,
    path: IMG_PATH,
    branch: BRANCH,
    headers,
    base64Content: imgBase64,
    message: `Update cat image (${catId})`,
  });

  if (!imgPutRes.ok) {
    const err = await imgPutRes.text();
    return `GitHub Image Error (${imgPutRes.status}): ${err}`;
  }

  // 4. Prepare and commit cat.json
  const newCat = {
    id: catId,
    tags: data.tags || [],
    created_at: data.createdAt || data.created_at,
    url: directCatUrl,
    mimetype: data.mimetype || "image/jpeg",
  };

  const jsonString = JSON.stringify(newCat, null, 2);
  const utf8Bytes = new TextEncoder().encode(jsonString);
  const jsonBase64 = arrayBufferToBase64(utf8Bytes);

  const jsonPutRes = await commitFileToGitHub({
    ghApi,
    owner: OWNER,
    repo: REPO,
    path: JSON_PATH,
    branch: BRANCH,
    headers,
    base64Content: jsonBase64,
    message: `Update cat metadata (${catId})`,
  });

  if (jsonPutRes.ok) {
    return `Success! Updated current-cat.jpg and cat.json with cat ${catId}`;
  } else {
    const err = await jsonPutRes.text();
    return `GitHub JSON Error (${jsonPutRes.status}): ${err}`;
  }
}
