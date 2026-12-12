// Собирает одиночный worker.js: вшивает интерфейс и картинку.
const fs = require("fs");
const src = fs.readFileSync(__dirname + "/src/worker.src.js", "utf8");
const html = fs.readFileSync(__dirname + "/src/app.html", "utf8");
const face = fs.readFileSync(__dirname + "/face.jpg").toString("base64");
const char = fs.readFileSync(__dirname + "/char.jpg").toString("base64");
const hero = fs.readFileSync(__dirname + "/hero.jpg").toString("base64");
let out = src
  .replace('/*__HTML__*/ ""', () => JSON.stringify(html))
  .replace('/*__HERO__*/ ""', () => JSON.stringify(hero))
  .replace('/*__FACE__*/ ""', () => JSON.stringify(face))
  .replace('/*__CHAR__*/ ""', () => JSON.stringify(char));
if (out === src) throw new Error("placeholders not found");
fs.writeFileSync(__dirname + "/worker.js", out);
console.log("worker.js", (out.length / 1024).toFixed(0) + " KB");
