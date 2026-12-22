"use strict";
const assert = require("node:assert/strict");
const run = require("./run-script").bytes;
const cli = "../bin/cli";
if (process.argv[2] === "--inject") {
  require("../src/crush").crush = () => { throw Error("forced"); };
  process.argv.splice(2, 1, "run", "--", process.execPath, "-e",
    'require("fs").writeSync(1,"INFO processed request 123 successfully\\n".repeat(100))');
  return require(cli);
}
if (process.argv[2] === "--fixture") {
  if (process.platform === "win32") process.env.PATHEXT = ".EXE";
  // Feed the same compressible fixture through the real CLI for each argv.
  const cp = require("node:child_process"), spawn = cp.spawn;
  cp.spawn = (_, args, options) => spawn(process.execPath, ["-e",
    'require("fs").writeSync(1,"INFO fixture\\n".repeat(50))'], options);
  process.argv.splice(2, 1, "run", "--");
  return require(cli);
}
const launch = (...args) => run(cli, "", "run", ...args);
// Direct writes also work on hosts restricting Node's socket operations.
function child(script, options = [], ...args) {
  return launch(...options, "--", process.execPath, "-e",
    'const write = require("fs").writeSync;' + script, "--", ...args);
}
assert.equal(require("../package.json").bin.jtt, "bin/cli.js");
const topHelp = run(cli, "", "--help");
assert.equal(topHelp.status, 0);
assert.match(String(topHelp.stdout), /jtt run --help/);
for (const flag of ["--help", "-h"]) {
  for (const opts of [["--budget", "100"], ["--level=max", "--stats"]]) {
    const result = launch(...opts, flag, "--", process.execPath, "-e", "process.exit(42)");
    assert.equal(result.status, 0);
    assert.match(String(result.stdout), /Usage: jtt run/);
    assert.equal(String(result.stderr), "");
  }
  const help = launch(flag);
  assert.equal(help.status, 0);
  assert.equal(String(help.stderr), "");
  for (const term of ["Usage: jtt run", "TTY", "--capture", "--raw", "256 KiB", "no retrieval"])
    assert.ok(String(help.stdout).includes(term), term);
}
for (const argv of [[], ["--"], ["--capture"], ["--unknown", "--", process.execPath]]) {
  const invalid = launch(...argv);
  assert.equal(invalid.status, 2);
  assert.match(String(invalid.stderr), /Usage: jtt run/);
}
assert.equal(launch("--level", "light", "--help").status, 0);
assert.equal(launch("--help", "--", "cmd").status, 0);
const namedHelp = run("./run.test", "", "--fixture", "--help");
assert.match(String(namedHelp.stdout), /INFO fixture/);
const args = ["--help", "-h", "a b", "'quoted\"", "$HOME", "*", "--stats", "a;b"];
const split = child('write(1,JSON.stringify(process.argv.slice(1)));write(2,"oops");process.exit(37)', [], ...args);
assert.equal(split.status, 37);
assert.deepEqual(JSON.parse(split.stdout), args);
assert.equal(String(split.stderr), "oops");

const line = "INFO processed request 123 successfully\n";
const log = n => `write(1,${JSON.stringify(line)}.repeat(${n}))`;
const compressed = child(log(4000), ["--capture", "--level", "max", "--stats"]);
assert.equal(compressed.status, 0);
assert.doesNotMatch(String(compressed.stderr), /jtt retrieve|stdin was not saved|Read the source file|id=/);
assert.match(String(compressed.stdout), /3999 repeats omitted/);
assert.doesNotMatch(String(compressed.stdout), /id=|\[jtt\]/);
assert.match(String(compressed.stderr), /stdout 160000 -> /);
for (const prefix of [Buffer.from([0,255]), Buffer.from([255]), Buffer.from("\x1b[31m")]) {
  const result = child(`write(1,Buffer.from([${[...prefix]}]));` + log(100));
  assert.deepEqual(result.stdout, Buffer.concat([prefix, Buffer.from(line.repeat(100))]));
}
assert.equal(String(child(log(100), ["--raw"]).stdout), line.repeat(100));
assert.equal(String(child('for(let i=0;i<100;i++)' + log(100)).stdout), line.repeat(10000));
const fallback = run("./run.test.js", "", "--inject");
assert.equal(String(fallback.stdout), line.repeat(100));
for (const command of [
  "git log --format=%s", "git log --pretty=raw", "git diff --stat",
  "git diff --name-only", "git diff --numstat", "git unknown log",
  "rg --json", "grep -c", "grep -l", "grep -nl", "npm test -- --json",
  "npm run test -- --json", "pnpm test -- --json", "next unknown"
]) {
  const argv = command.split(" ");
  assert.equal(require("../src/formatters").commandFormat(argv), undefined, command);
  const result = run("./run.test.js", "", "--fixture", ...argv);
  assert.equal(result.status, 0, command);
  assert.equal(String(result.stdout), "INFO fixture\n".repeat(50), command);
}
for (const args of [[], ["git", "status"], ["--"]]) {
  const invalid = launch(...args);
  assert.equal(invalid.status, 2);
  assert.match(String(invalid.stderr), /Usage: jtt run/);
}
const missing = launch("--", "jtt-nonexistent-72a40a");
assert.equal(missing.status, 127);
assert.match(String(missing.stderr), /jtt-nonexistent-72a40a.*ENOENT/);

for (const streams of [[1], [2], [1, 2]]) {
  // Node sets child pipe fds nonblocking; retry EAGAIN like a real writer.
  const result = child('const nap=new Int32Array(new SharedArrayBuffer(4));'+
    'const put=(fd,buf)=>{for(let n=0;n<buf.length;){try{n+=write(fd,buf.subarray(n))}catch(e){if(e.code!=="EAGAIN")throw e;Atomics.wait(nap,0,0,1)}}};'+
    'for(let i=0;i<160;i++) for(const fd of '+JSON.stringify(streams)+
    ')put(fd,Buffer.alloc(8192,fd+64));process.exitCode=43');
  assert.equal(result.status, 43);
  for (const [fd, data] of [[1,result.stdout],[2,result.stderr]]) {
    assert.equal(data.length, streams.includes(fd) ? 1310720 : 0);
    assert(data.equals(Buffer.alloc(data.length, fd+64)));
  }
}
const both = child(log(100)+';write(2,"DEBUG separate message\\n".repeat(51))');
assert.match(String(both.stdout), /^INFO .*?\n.*99 repeats omitted/);
assert.match(String(both.stderr), /^DEBUG separate message\n.*50 repeats omitted/);
assert(!both.stdout.includes("DEBUG") && !both.stderr.includes("INFO"));

const { isBatch } = require("../bin/run");
const windows = { PATH: '"C:\\Program Files\\bin";D:\\other', PATHEXT: ".EXE;.CMD;.BAT" };
const probe = (name, ...files) => isBatch(name, "win32", windows, "C:\\work", p => files.includes(p));
for (const name of ["npm", "pnpm", "yarn"]) {
  const base = "C:\\Program Files\\bin\\"+name;
  assert(probe(name, base+".CMD"));
  assert(!probe(name, base+".CMD", base+".EXE"));
  assert(probe(name, base+".BAT", "D:\\other\\"+name+".EXE"));
}
assert(probe(".\\x", "C:\\work\\x.CMD"));
assert(probe("./tools/x", "C:\\work\\tools\\x.CMD"));
assert(probe("\\\\server\\share\\x", "\\\\server\\share\\x.BAT"));
assert(probe("a & b.CmD") && probe("x.bat"));
assert(!probe("absent"));
assert(!isBatch("npm.cmd", "linux"));

if (process.platform !== "win32") {
  const pipe = launch("--raw", "--", "sh", "-c",
    'printf piped | "$1" "$2" run --capture -- cat', "sh", process.execPath, require.resolve(cli));
  assert.equal(String(pipe.stdout), "piped");
  for (const mode of [[], ["--capture"], ["--raw"]]) {
    const result = run(cli, "input\n", "run", ...mode, "--", process.execPath, "-e",
      'const fs=require("fs");fs.writeSync(1,fs.readFileSync(0))');
    assert.equal(String(result.stdout), "input\n");
  }
  // An exited group leader can leave a grandchild holding the output pipe.
  const survivor = `
    const [leader, wrapper] = process.argv.slice(1).map(Number);
    process.on("SIGTERM", () => {
      require("fs").writeSync(1, "forwarded");
      process.exit(0);
    });
    setTimeout(() => process.exit(9), 3000);
    const wait = setInterval(() => {
      if (process.ppid === leader) return;
      clearInterval(wait);
      process.kill(wrapper, "SIGTERM");
    }, 20);
  `;
  const orphan = child(`
    require("child_process").spawn(process.execPath,
      ["-e", ${JSON.stringify(survivor)}, String(process.pid), String(process.ppid)],
      {stdio:"inherit"}).unref();
    process.exitCode = 17;
  `);
  assert.equal(orphan.status, 17);
  assert.equal(String(orphan.stdout), "forwarded");

  for (const signal of ["SIGINT","SIGTERM"]) {
    // The grandchild signals only the wrapper. Both descendants must receive
    // the forwarded signal, otherwise the watchdog reports a failure.
    const grandchild = 'const fs=require("fs");process.on(' + JSON.stringify(signal) +
      ',()=>{fs.writeSync(2,"grandchild");process.exit(0)});setTimeout(()=>process.exit(9),3000);' +
      'process.kill(Number(process.argv[1]),'+JSON.stringify(signal)+')';
    const result = child('process.on('+JSON.stringify(signal)+
      ',()=>{write(1,"child");process.exit(41)});setTimeout(()=>process.exit(9),3000);' +
      'require("child_process").spawn(process.execPath,["-e",'+JSON.stringify(grandchild)+
      ',String(process.ppid)],{stdio:"inherit"})');
    assert.equal(result.status, 41);
    assert.equal(String(result.stdout), "child");
    assert.equal(String(result.stderr), "grandchild");
  }
}

assert.equal(launch("--level", "bad", "--", process.execPath).status, 2);
if (process.platform !== "win32")
  for (const signal of ["SIGINT", "SIGTERM"])
    assert.equal(child(`process.kill(process.pid,"${signal}")`).signal, signal);

// Exercise the pasteable code directly so documentation changes are covered.
{
  const read = file => require("node:fs").readFileSync(require("node:path").join(__dirname, "..", file), "utf8")
    .replace(/\r\n/g, "\n");
  const guides = ["README.md", "README.ja.md"].map(read);
  const example = read("examples/agent-instructions.md");
  const snippet = doc => doc.match(/```markdown\n([\s\S]*?)\n```/)[1];
  assert.ok(snippet(example).includes("jtt run --capture -- git diff"));
  assert.equal(snippet(guides[0]), snippet(example));
  const flags = doc => snippet(doc).match(/--[\w-]*/g);
  assert.deepEqual(flags(guides[1]), flags(example));
  const functions = guides.map(doc => doc.match(/```bash\n(jdiff\(\)[\s\S]*?)\n```/)[1]);
  assert.equal(functions[0], functions[1]);
  for (const doc of guides) assert.ok(doc.includes("jtt run --capture --stats -- node --test"));

  if (process.platform !== "win32") {
    const { spawnSync } = require("node:child_process");
    for (const [shell, ...options] of [["bash", "--noprofile", "--norc"], ["zsh", "-f"]]) {
      // Avoid socket pairs on restricted hosts. Check argv inside the shell.
      const invoke = (command, expected) => spawnSync(shell, [...options, "-c", `
        jtt() {
          [ "$#" = 9 ] && [ "$1" = run ] && [ "$2" = --capture ] &&
            [ "$3" = --stats ] && [ "$4" = -- ] && [ "$5" = "${expected}" ] &&
            [ "$6" = "${expected === "git" ? "diff" : "--test"}" ] &&
            [ "$7" = --help ] && [ "$8" = "a b" ] && [ "$9" = "*.js" ] || return 99
          return 37
        }
        ${functions[0]}
        ${command}
      `], { stdio: "ignore", env: { PATH: process.env.PATH }, cwd: __dirname });
      const missing = invoke("jtest", "");
      if (missing.error?.code === "ENOENT") continue;
      assert.ifError(missing.error);
      assert.equal(missing.status, 2, shell);
      for (const [command, expected] of [["jdiff", "git"], ["jtest node --test", "node"]]) {
        const result = invoke(command + ' --help "a b" "*.js"', expected);
        assert.equal(result.status, 37, shell + " " + command);
      }
    }
  }
}
console.log("run wrapper passed");
