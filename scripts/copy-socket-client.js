const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const candidates = [
  path.join(
    root,
    "node_modules",
    "socket.io-client",
    "dist",
    "socket.io.min.js",
  ),
  path.join(root, "node_modules", "socket.io-client", "dist", "socket.io.js"),
];
const src = candidates.find((p) => fs.existsSync(p));
const outDir = path.join(root, "frontend", "vendor");
const outFile = path.join(outDir, "socket.io.min.js");

fs.mkdirSync(outDir, { recursive: true });

if (!src) {
  console.warn(
    "[socket] socket.io-client chưa có trong node_modules. Chạy: npm install",
  );
  process.exit(0);
}

fs.copyFileSync(src, outFile);
console.log(
  "[socket] Copied Socket.IO client -> frontend/vendor/socket.io.min.js",
);
