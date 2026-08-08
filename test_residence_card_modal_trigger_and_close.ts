import * as fs from "fs";
import * as path from "path";
import * as assert from "assert";

console.log("🚀 STARTING R1-U1-FIX4 MODAL TRIGGER AND CLOSE VERIFICATION...");

const taskListPath = path.join(process.cwd(), "src/components/TaskList.tsx");
const modalPath = path.join(process.cwd(), "src/components/document-ocr/ResidenceCardUploadModal.tsx");

assert.ok(fs.existsSync(taskListPath), "TaskList.tsx should exist");
assert.ok(fs.existsSync(modalPath), "ResidenceCardUploadModal.tsx should exist");

const taskListContent = fs.readFileSync(taskListPath, "utf-8");
const modalContent = fs.readFileSync(modalPath, "utf-8");

// 1. Confirm showResidenceCardModal state initialization in TaskList
assert.ok(
  taskListContent.includes("const [showResidenceCardModal, setShowResidenceCardModal] = useState(false);"),
  "showResidenceCardModal must be initialized to false"
);

// 2. Confirm the synchronizing useEffect in TaskList
assert.ok(
  taskListContent.includes("useEffect(() => {") &&
  taskListContent.includes("if (!isModalOpen) {") &&
  taskListContent.includes("setShowResidenceCardModal(false);"),
  "TaskList must synchronize showResidenceCardModal state when isModalOpen is closed"
);

// 3. Confirm ResidenceCardUploadModal checks isOpen early
assert.ok(
  modalContent.includes("if (!isOpen) return null;"),
  "ResidenceCardUploadModal must return null early when !isOpen"
);

// 4. Confirm the close button has the accessible aria-label
assert.ok(
  modalContent.includes('aria-label="등록증 OCR 창 닫기"'),
  "Close button must contain the accessible label aria-label=\"등록증 OCR 창 닫기\""
);

console.log("✅ ALL R1-U1-FIX4 SPECIFIC VERIFICATION CHECKS PASSED SUCCESSFULLY!");
process.exit(0);
