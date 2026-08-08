sed -i -e '/app.get("\/api\/hikorea-notices"/i \
app.get("/api/jobs", async (req, res) => {\
  try {\
    const response = await axios.get("https://www.jobploy.kr/ko/recruit/list/depopulation", {\
      headers: {\
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"\
      }\
    });\
    const $ = cheerio.load(response.data);\
    const jobs: any[] = [];\
    $(".recruit-list .item").each((i, el) => {\
      const link = $(el).find("a.item_link").attr("href");\
      const company = $(el).find(".top_line .text-info").text().trim();\
      const title = $(el).find(".recruit_title .title").text().trim();\
      const img = $(el).find(".img_box .square").css("background");\
      let imageUrl = "";\
      if (img) {\
        const match = img.match(/url\\((.*?)\\)/);\
        if (match && match[1]) {\
          imageUrl = match[1].replace(/["']/g, "");\
        }\
      }\
      const tags: string[] = [];\
      $(el).find(".tags .tag").each((_, tagEl) => {\
        let text = $(tagEl).text().trim().replace(/\\s+/g, " ");\
        if (text && text !== "JOBPLOY PICK") {\
           tags.push(text);\
        }\
      });\
      if (company && title) {\
        jobs.push({ link, company, title, imageUrl, tags });\
      }\
    });\
    res.json(jobs);\
  } catch (error) {\
    console.error("Failed to fetch jobs:", error);\
    res.status(500).json({ error: "Failed to fetch jobs" });\
  }\
});\
' server.ts
