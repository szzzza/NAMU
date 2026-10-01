import type { IncomingMessage, ServerResponse } from "http";

const cleanEnv = (val?: string) =>
  val?.trim().replace(/^"|"$/g, "").replace(/^'|'$/g, "");

function getOAuth2Client(googleObj: any) {
  const adminClientId =
    cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_ID) ||
    cleanEnv(process.env.GOOGLE_ADMIN_CLIENT_ID);
  const adminClientSecret =
    cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_SECRET) ||
    cleanEnv(process.env.GOOGLE_ADMIN_CLIENT_SECRET);
  const adminRefreshToken =
    cleanEnv(process.env.ADMIN_GOOGLE_REFRESH_TOKEN) ||
    cleanEnv(process.env.GOOGLE_ADMIN_REFRESH_TOKEN);

  if (!adminClientId || !adminClientSecret || !adminRefreshToken) {
    return null;
  }
  const client = new googleObj.auth.OAuth2(
    adminClientId,
    adminClientSecret,
    cleanEnv(process.env.APP_URL) || "https://developers.google.com/oauthplayground"
  );
  client.setCredentials({ refresh_token: adminRefreshToken });
  return client;
}

async function parseBody(req: IncomingMessage): Promise<any> {
  if ((req as any).body && typeof (req as any).body === "object") {
    return (req as any).body;
  }
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      if (!body.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  try {
    const urlObj = new URL(req.url || "", "http://localhost");
    let body: any = {};
    if (req.method === "POST") {
      body = await parseBody(req);
    }

    const isFileStreamReq =
      req.url?.includes("drive-image") ||
      req.url?.includes("drive-file") ||
      req.url?.includes("drive-download") ||
      ["GET_IMAGE", "GET_FILE", "VIEW_FILE", "DOWNLOAD"].includes(
        (urlObj.searchParams.get("action") || body.action || "").toUpperCase()
      );

    const action = (
      body.action ||
      urlObj.searchParams.get("action") ||
      (isFileStreamReq
        ? "GET_FILE"
        : req.method === "GET" && !urlObj.searchParams.get("folderId")
        ? "STATUS"
        : "")
    ).toUpperCase();

    const { google } = await import("googleapis");
    const client = getOAuth2Client(google);

    // Legacy URL-based or query-based action fallback ONLY if action is not provided
    const resolvedAction = action || (
      isFileStreamReq
        ? "GET_FILE"
        : req.url?.includes("move-drive-file")
        ? "MOVE_FILE"
        : req.url?.includes("drive-upload-session")
        ? "UPLOAD_SESSION"
        : req.url?.includes("templates")
        ? "GET_TEMPLATES"
        : req.method === "DELETE" && req.url?.includes("/api/drive-file/")
        ? "DELETE_FILE"
        : req.method === "DELETE" && req.url?.includes("/api/drive-folder/")
        ? "DELETE_FOLDER"
        : (req.method === "GET" || req.method === "POST") && (urlObj.searchParams.get("folderId") || req.url?.includes("/api/drive-list-folder"))
        ? "LIST_FOLDER"
        : (req.method === "POST" || req.method === "GET") && (urlObj.searchParams.get("fileId") || req.url?.includes("/api/drive-trash"))
        ? "TRASH"
        : req.method === "GET"
        ? "STATUS"
        : ""
    );

    // 1. STATUS
    if (resolvedAction === "STATUS") {
      if (!client) {
        res.statusCode = 200;
        res.end(JSON.stringify({ connected: false, reason: "credentials_missing" }));
        return;
      }
      try {
        const token = await client.getAccessToken();
        res.statusCode = 200;
        res.end(JSON.stringify({ connected: !!token.token }));
      } catch (e: any) {
        console.warn("[drive-action] Drive status check failed:", e?.message);
        res.statusCode = 200;
        res.end(JSON.stringify({ connected: false, error: e?.message }));
      }
      return;
    }

    if (!client) {
      res.statusCode = 500;
      res.end(
        JSON.stringify({
          error: "Admin Google Drive credentials are not fully configured in environment variables.",
        })
      );
      return;
    }

    const drive = google.drive({ version: "v3", auth: client });

    // 0. File & Image Stream Proxy (GET_FILE, GET_IMAGE, VIEW_FILE, DOWNLOAD)
    if (["GET_FILE", "GET_IMAGE", "VIEW_FILE", "DOWNLOAD"].includes(resolvedAction)) {
      const fileId =
        body.fileId ||
        urlObj.searchParams.get("fileId") ||
        (req.url?.match(/\/api\/drive-(?:image|file|download)\/([^?]+)/)?.[1] ?? "");

      if (!fileId) {
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ error: "Missing fileId" }));
        return;
      }

      try {
        const meta = await drive.files.get({
          fileId,
          fields: "name, mimeType",
        });
        const fileName = meta.data.name || "file";
        const mimeType = meta.data.mimeType || "application/octet-stream";

        const response = await drive.files.get(
          { fileId, alt: "media" },
          { responseType: "stream" }
        );

        res.statusCode = 200;
        res.setHeader("Content-Type", mimeType);
        res.setHeader(
          "Cache-Control",
          "public, max-age=86400, stale-while-revalidate=604800"
        );

        const isForceDownload =
          urlObj.searchParams.get("download") === "1" ||
          urlObj.searchParams.get("download") === "true" ||
          body.download === true ||
          resolvedAction === "DOWNLOAD" ||
          req.url?.includes("/api/drive-download/");

        const encodedFileName = encodeURIComponent(fileName);
        if (!isForceDownload && (mimeType.startsWith("image/") || mimeType === "application/pdf")) {
          res.setHeader(
            "Content-Disposition",
            `inline; filename*=UTF-8''${encodedFileName}`
          );
        } else {
          res.setHeader(
            "Content-Disposition",
            `attachment; filename*=UTF-8''${encodedFileName}`
          );
        }

        const stream = response.data;
        const cleanup = () => {
          if (stream && !stream.destroyed && typeof stream.destroy === "function") {
            stream.destroy();
          }
        };

        req.on("close", cleanup);
        res.on("close", cleanup);

        stream
          .on("end", () => {
            req.off?.("close", cleanup);
            res.off?.("close", cleanup);
          })
          .on("error", (err: any) => {
            req.off?.("close", cleanup);
            res.off?.("close", cleanup);
            cleanup();

            const isAbort =
              err?.message === "aborted" ||
              err?.message?.includes?.("aborted") ||
              err?.code === "ERR_STREAM_PREMATURE_CLOSE" ||
              err?.code === "ECONNRESET" ||
              err?.name === "AbortError" ||
              req.destroyed ||
              res.destroyed ||
              res.writableEnded;

            if (!isAbort) {
              console.error("Error streaming drive file:", err);
            }

            if (!res.headersSent && !res.destroyed && !res.writableEnded) {
              res.statusCode = 500;
              res.end("Error streaming file");
            }
          })
          .pipe(res);
        return;
      } catch (error: any) {
        const status = error.response?.status || error.status || 500;
        if (status === 404) {
          res.statusCode = 404;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ error: "File not found", fileId }));
        } else {
          console.error(`Error fetching drive file (${status}):`, error.message || error);
          res.statusCode = status;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ error: error.message || "Error fetching file" }));
        }
        return;
      }
    }

    // MOVE_FILE
    else if (resolvedAction === "MOVE_FILE") {
      const fileId = body.fileId || urlObj.searchParams.get("fileId");
      const addParents = body.addParents || urlObj.searchParams.get("addParents");
      const removeParents = body.removeParents || urlObj.searchParams.get("removeParents");

      if (!fileId || !addParents) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing fileId or addParents" }));
        return;
      }

      const updateParams: any = {
        fileId,
        addParents,
        fields: "id, parents",
      };
      if (removeParents) {
        updateParams.removeParents = removeParents;
      }

      const response = await drive.files.update(updateParams);
      res.statusCode = 200;
      res.end(JSON.stringify({ success: true, file: response.data }));
      return;
    }

    // DELETE_FILE
    else if (resolvedAction === "DELETE_FILE") {
      const fileId =
        body.fileId ||
        urlObj.searchParams.get("fileId") ||
        (req.url?.match(/\/api\/drive-file\/([^?]+)/)?.[1] ?? "");

      if (!fileId) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing fileId" }));
        return;
      }

      try {
        await drive.files.delete({ fileId });
        res.statusCode = 200;
        res.end(JSON.stringify({ success: true }));
      } catch (delErr: any) {
        if (delErr.response?.status === 404 || delErr.status === 404) {
          res.statusCode = 200;
          res.end(JSON.stringify({ success: true, message: "File already deleted" }));
          return;
        }
        throw delErr;
      }
      return;
    }

    // DELETE_FOLDER
    else if (resolvedAction === "DELETE_FOLDER") {
      const folderId =
        body.folderId ||
        urlObj.searchParams.get("folderId") ||
        (req.url?.match(/\/api\/drive-folder\/([^?]+)/)?.[1] ?? "");

      if (!folderId) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing folderId" }));
        return;
      }

      const filesRes = await drive.files.list({
        q: `'${folderId}' in parents and trashed = false`,
        fields: "files(id)",
      });

      if (filesRes.data.files && filesRes.data.files.length === 0) {
        try {
          await drive.files.delete({ fileId: folderId });
          res.statusCode = 200;
          res.end(JSON.stringify({ success: true, deleted: true }));
          return;
        } catch (delErr: any) {
          if (delErr.response?.status === 404 || delErr.status === 404) {
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                success: true,
                deleted: true,
                message: "Folder already deleted",
              })
            );
            return;
          }
          throw delErr;
        }
      } else {
        res.statusCode = 200;
        res.end(JSON.stringify({ success: true, deleted: false, reason: "not_empty" }));
        return;
      }
    }

    // 2. LIST_FOLDER
    else if (resolvedAction === "LIST_FOLDER") {
      const folderId =
        body.folderId ||
        urlObj.searchParams.get("folderId") ||
        (req.url?.match(/\/api\/drive-(?:action|list-folder)\/([^?]+)/)?.[1] ?? "");

      if (!folderId) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing folderId" }));
        return;
      }

      const response = await drive.files.list({
        q: `'${folderId}' in parents and trashed = false`,
        fields: "files(id, name, mimeType, size, webViewLink, modifiedTime, parents)",
        pageSize: 1000,
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      res.statusCode = 200;
      res.end(JSON.stringify({ files: response.data.files || [] }));
      return;
    }

    // 3. TRASH
    else if (resolvedAction === "TRASH") {
      const fileId =
        body.fileId ||
        urlObj.searchParams.get("fileId") ||
        (req.url?.match(/\/api\/drive-(?:action|trash)\/([^?]+)/)?.[1] ?? "");

      if (!fileId) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing fileId" }));
        return;
      }

      try {
        await drive.files.update({
          fileId,
          requestBody: { trashed: true },
        });

        res.statusCode = 200;
        res.end(JSON.stringify({ success: true }));
      } catch (trashErr: any) {
        if (trashErr?.response?.status === 404 || trashErr?.status === 404) {
          res.statusCode = 200;
          res.end(JSON.stringify({ success: true, message: "File already not found or trashed" }));
          return;
        }
        throw trashErr;
      }
      return;
    }

    // 4. UPLOAD_SESSION
    else if (resolvedAction === "UPLOAD_SESSION") {
      const { folderId, filename, contentType, fileSize, origin } = body;

      if (!folderId || !filename) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing folderId or filename" }));
        return;
      }

      const tokenRes = await client.getAccessToken();
      if (!tokenRes || !tokenRes.token) {
        throw new Error("Failed to acquire access token from refresh token");
      }

      const axios = (await import("axios")).default;
      const sessionRes = await axios.post(
        `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable`,
        {
          name: filename,
          parents: [folderId],
        },
        {
          headers: {
            Authorization: `Bearer ${tokenRes.token}`,
            "X-Upload-Content-Type": contentType || "application/octet-stream",
            "X-Upload-Content-Length": (fileSize || 0).toString(),
            "Content-Type": "application/json; charset=UTF-8",
            Origin: origin || "",
          },
        }
      );

      const uploadUrl = sessionRes.headers.location;
      if (!uploadUrl) {
        throw new Error("Google did not return an upload URL");
      }

      res.statusCode = 200;
      res.end(JSON.stringify({ uploadUrl }));
      return;
    }

    // 4.5. SHARE_FILE / ENSURE_PERMISSIONS
    else if (resolvedAction === "SHARE_FILE" || resolvedAction === "ENSURE_PERMISSIONS") {
      const fileId = body.fileId || urlObj.searchParams.get("fileId");
      if (!fileId) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing fileId" }));
        return;
      }
      try {
        await drive.permissions.create({
          fileId,
          requestBody: {
            role: "reader",
            type: "anyone",
          },
        });
        res.statusCode = 200;
        res.end(JSON.stringify({ success: true }));
      } catch (err: any) {
        console.warn(`[drive-action] Failed to set public reader permission for ${fileId}:`, err?.message);
        res.statusCode = 200;
        res.end(JSON.stringify({ success: false, error: err?.message }));
      }
      return;
    }

    // 5. GET_TEMPLATES
    else if (resolvedAction === "GET_TEMPLATES") {
      if (!client) {
        res.statusCode = 200;
        res.end(JSON.stringify([]));
        return;
      }

      const drive = google.drive({ version: "v3", auth: client });

      // 1. Get root template folder
      const rootRes = await drive.files.list({
        q: "name = 'NAMU_Uploads' and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
        fields: "files(id)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });
      const rootId = rootRes.data.files?.[0]?.id;
      if (!rootId) {
        res.statusCode = 200;
        res.end(JSON.stringify([]));
        return;
      }

      const templatesRootRes = await drive.files.list({
        q: `name = '서식관리' and '${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        fields: "files(id)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });
      const templatesRootId = templatesRootRes.data.files?.[0]?.id;
      if (!templatesRootId) {
        res.statusCode = 200;
        res.end(JSON.stringify([]));
        return;
      }

      // 2. List categories (folders)
      const categoriesRes = await drive.files.list({
        q: `'${templatesRootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        fields: "files(id, name)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      const categories = categoriesRes.data.files || [];
      const allTemplates: any[] = [];

      // 3. List files in each category
      for (const cat of categories) {
        if (!cat.id) continue;
        const directFilesRes = await drive.files.list({
          q: `'${cat.id}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`,
          fields: "files(id, name, mimeType, webViewLink, size, createdTime)",
          includeItemsFromAllDrives: true,
          supportsAllDrives: true,
          corpora: "allDrives",
        });
        const directFiles = directFilesRes.data.files || [];

        const subfoldersRes = await drive.files.list({
          q: `'${cat.id}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
          fields: "files(id, name)",
          includeItemsFromAllDrives: true,
          supportsAllDrives: true,
          corpora: "allDrives",
        });
        const subfolders = subfoldersRes.data.files || [];

        let allCategoryFiles = [...directFiles];

        for (const folder of subfolders) {
          if (!folder.id) continue;
          const subFilesRes = await drive.files.list({
            q: `'${folder.id}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`,
            fields: "files(id, name, mimeType, webViewLink, size, createdTime)",
            includeItemsFromAllDrives: true,
            supportsAllDrives: true,
            corpora: "allDrives",
          });
          if (subFilesRes.data.files) {
            allCategoryFiles = [...allCategoryFiles, ...subFilesRes.data.files];
          }
        }

        allCategoryFiles.forEach((f) => {
          allTemplates.push({
            id: f.id,
            name: f.name,
            fileName: f.name,
            category: cat.name,
            webViewLink: f.webViewLink,
            fileData: f.webViewLink,
            size: f.size,
            createdAt: f.createdTime,
            driveFileId: f.id,
            driveFolderId: cat.id,
          });
        });
      }

      res.statusCode = 200;
      res.end(JSON.stringify(allTemplates));
      return;
    }

    res.statusCode = 400;
    res.end(JSON.stringify({ error: `Unknown or missing action: ${resolvedAction || action}` }));
  } catch (error: any) {
    console.error("[drive-action] Error:", error?.response?.data || error?.message || error);
    const message = error?.response?.data?.error?.message || error?.message || "Drive action failed";
    res.statusCode = error?.response?.status || 500;
    res.end(JSON.stringify({ error: message }));
  }
}
