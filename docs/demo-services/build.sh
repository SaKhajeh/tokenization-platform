#!/bin/sh
# Builds docs/demo-services/demo.html: the services-and-contracts demo (doc 09 redesign, 1405/09/30).
# The page uses the apps' real stylesheets (packages/ui, apps/web, apps/admin), the real Jalali and money helpers
# (packages/domain), and the anonymized contract templates (templates.js). Run from anywhere.
set -e
cd "$(dirname "$0")"
../../node_modules/.bin/esbuild entry.ts --bundle --format=iife --global-name=TP --minify --platform=browser --target=es2020 --outfile=engine.js --log-level=warning
node -e '
const fs = require("fs");
const css = (p) => fs.readFileSync(p, "utf8").replace(/@import[^;]*;/g, "");
const ui = css("../../packages/ui/src/styles.css");
const styles = { co: ui + css("../../apps/web/app/app.css") + css("company.css"), st: ui + css("../../apps/admin/app/app.css") + css("staff.css"), doc: css("contract.css") };
const page = fs.readFileSync("shell.html", "utf8")
  .replace("/*ENGINE*/", () => fs.readFileSync("engine.js", "utf8") + ";window.TP=TP;")
  .replace("/*DATA*/", () => fs.readFileSync("templates.js", "utf8") + "window.APP_CSS=" + JSON.stringify(styles) + ";")
  .replace("/*APP*/", () => fs.readFileSync("app.js", "utf8"));
fs.writeFileSync("demo.html", page);
fs.unlinkSync("engine.js");
console.log("docs/demo-services/demo.html", page.length, "bytes");'
