const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');
content = content.replace(
  "const [showOcrReview, setShowOcrReview] = useState(false);",
  "const [showOcrReview, setShowOcrReview] = useState(false);\n  const [showResidenceCardModal, setShowResidenceCardModal] = useState(false);"
);
fs.writeFileSync(file, content);
console.log("Patched state");
