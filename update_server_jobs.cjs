const fs = require('fs');
let content = fs.readFileSync('server.ts', 'utf8');

const startIdx = content.indexOf('app.get("/api/jobs"');
const endIdx = content.indexOf('app.get("/api/hikorea-notices"');

if (startIdx !== -1 && endIdx !== -1) {
  const before = content.substring(0, startIdx);
  const after = content.substring(endIdx);
  
  const newApi = `app.get("/api/jobs", async (req, res) => {
  try {
    const page = Number(req.query.page) || 1;
    const search = String(req.query.search || "").toLowerCase();
    
    const db = getAdminDb();
    if (!db) {
      throw new Error("Firestore Admin SDK not initialized");
    }

    const jobsSnapshot = await db.collection("jobs")
      .orderBy("createdAt", "desc")
      .get();
      
    let list = jobsSnapshot.docs.map((doc: any) => ({
      id: doc.id,
      ...doc.data()
    }));
    
    if (search) {
      list = list.filter((j: any) => 
        (j.title && j.title.toLowerCase().includes(search)) || 
        (j.company && j.company.toLowerCase().includes(search)) ||
        (j.description && j.description.toLowerCase().includes(search)) ||
        (j.tags && j.tags.some((t: string) => t.toLowerCase().includes(search)))
      );
    }
    
    const limit = 10;
    const start = (page - 1) * limit;
    const paginated = list.slice(start, start + limit);
    const hasNextPage = list.length > start + limit;
    
    res.json({ jobs: paginated, hasNextPage });
  } catch (error) {
    console.error("Failed to fetch jobs:", error);
    res.status(500).json({ error: "Failed to fetch jobs" });
  }
});

`;
  fs.writeFileSync('server.ts', before + newApi + after);
  console.log('Replaced /api/jobs in server.ts');
} else {
  console.log('Could not find /api/jobs or /api/hikorea-notices');
}
