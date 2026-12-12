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

  // 1. Fetch random cat metadata from CATAAS
  const cataasBase = "https://cataas.com";
  const catRes = await fetch(cataasBase + "/cat?json=true");
  if (!catRes.ok) return `Failed to fetch from CATAAS: ${catRes.status}`;

  const data = await catRes.json();
  const catId = data._id || data.id;

  const newCat = {
    id: catId,
    tags: data.tags || [],
    created_at: data.createdAt || data.created_at,
    url: `${cataasBase}/cat/${catId}?position=center`,
    mimetype: data.mimetype || "image/jpeg",
  };

  // 2. Get existing cat.json SHA from GitHub
  const ghApi = "https://api." + "github.com";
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
    return `Success! Updated cat.json with cat ${catId}`;
  } else {
    const err = await putRes.text();
    return `GitHub Error (${putRes.status}): ${err}`;
  }
}
