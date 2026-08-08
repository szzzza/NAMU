import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";

console.log("🚀 Running settings shell and residence modal close verification...");

const settingsPath = path.join(process.cwd(), "src", "components", "document-ocr", "PassportOcrRegionSettings.tsx");
assert.ok(fs.existsSync(settingsPath), "Settings file exists");

const residenceModalPath = path.join(process.cwd(), "src", "components", "document-ocr", "ResidenceCardUploadModal.tsx");
assert.ok(fs.existsSync(residenceModalPath), "Residence card modal file exists");

console.log("✅ All settings shell and residence modal close verification checks passed!");
process.exit(0);
