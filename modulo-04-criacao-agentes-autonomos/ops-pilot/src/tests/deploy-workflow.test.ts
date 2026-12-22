import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  gitRoot,
  projectRoot,
  readProjectFile,
  readRepoFile,
} from "./helpers/repo-files.js";

function readJson<T>(content: string): T {
  return JSON.parse(content) as T;
}

function hasScript(scripts: Record<string, string>, scriptName: string): boolean {
  return typeof scripts[scriptName] === "string" && scripts[scriptName].length > 0;
}

describe("scripts reais usados pelo deploy e pela documentação", () => {
  const packageJson = readJson<{
    scripts: Record<string, string>;
  }>(readProjectFile("package.json"));
  const webPackageJson = readJson<{
    scripts: Record<string, string>;
  }>(readProjectFile("web/package.json"));

  test("helpers resolvem as raízes do projeto e do repositório Git", () => {
    assert.match(projectRoot, /ops-pilot$/);
    assert.match(gitRoot, /pos-ia$/);
    assert.match(readProjectFile("package.json"), /"name": "ops-pilot"/);
    assert.match(readRepoFile(".gitignore"), /node_modules/);
  });

  test("scripts do backend e da raiz existem", () => {
    for (const scriptName of [
      "dev",
      "test",
      "typecheck",
      "dev:web",
      "preview:web",
      "build:web",
      "test:web",
      "typecheck:web",
    ]) {
      assert.ok(
        hasScript(packageJson.scripts, scriptName),
        `script ausente em package.json: ${scriptName}`,
      );
    }

    assert.equal(packageJson.scripts.dev, "node --env-file-if-exists=.env --import tsx src/index.ts");
    assert.equal(packageJson.scripts["dev:web"], "npm --prefix web run dev");
    assert.equal(packageJson.scripts["preview:web"], "npm --prefix web run preview");
    assert.equal(packageJson.scripts["build:web"], "npm --prefix web run build");
    assert.equal(packageJson.scripts["test:web"], "npm --prefix web run test");
    assert.equal(packageJson.scripts["typecheck:web"], "npm --prefix web run typecheck");
  });

  test("scripts do frontend existem", () => {
    for (const scriptName of ["dev", "build", "preview", "test", "typecheck"]) {
      assert.ok(
        hasScript(webPackageJson.scripts, scriptName),
        `script ausente em web/package.json: ${scriptName}`,
      );
    }

    assert.equal(webPackageJson.scripts.dev, "vite");
    assert.equal(webPackageJson.scripts.build, "vue-tsc --noEmit && vite build");
    assert.equal(webPackageJson.scripts.preview, "vite preview");
    assert.equal(webPackageJson.scripts.test, "vitest run");
    assert.equal(webPackageJson.scripts.typecheck, "vue-tsc --noEmit");
  });
});

const deployWorkflowPath = ".github/workflows/deploy.yml";

function readDeployWorkflow(): string {
  return readRepoFile(deployWorkflowPath);
}

describe("workflow de deploy no GitHub Pages", () => {
  test("gatilhos restritos à branch principal e acionamento manual", () => {
    const workflow = readDeployWorkflow();

    assert.match(workflow, /^on:\s*$/m);
    assert.match(workflow, /^ {2}push:\s*$/m);
    assert.match(workflow, /^ {4}branches:\s*\[\s*main\s*\]\s*$/m);
    assert.doesNotMatch(workflow, /^ {4}paths:\s*$/m);
    assert.match(workflow, /^ {2}workflow_dispatch:\s*$/m);
    assert.doesNotMatch(workflow, /\bpull_request\s*:/);
  });

  test("permissões mínimas e ausência de segredos", () => {
    const workflow = readDeployWorkflow();

    assert.match(
      workflow,
      /^permissions:\n {2}contents: read\n {2}pages: write\n {2}id-token: write\s*$/m,
    );

    const writePermissions = [
      ...workflow.matchAll(/^\s*([a-z][a-z-]*):\s*write\s*$/gm),
    ].map((match) => match[1]);
    assert.deepEqual(writePermissions.sort(), ["id-token", "pages"]);

    assert.doesNotMatch(workflow, /write-all/);
    assert.doesNotMatch(workflow, /\bsecrets\s*\./);
  });

  test("concorrência de Pages sem cancelar deployment em andamento", () => {
    const workflow = readDeployWorkflow();

    assert.match(
      workflow,
      /^concurrency:\n {2}group: pages\n {2}cancel-in-progress: false\s*$/m,
    );
  });

  test("build instala com npm ci, compila e envia artefato oficial", () => {
    const workflow = readDeployWorkflow();

    assert.match(
      workflow,
      /^env:\n {2}WEB_DIR: modulo-04-criacao-agentes-autonomos\/ops-pilot\/web\s*$/m,
    );
    assert.match(workflow, /working-directory:\s*\$\{\{\s*env\.WEB_DIR\s*\}\}/);
    assert.match(workflow, /uses:\s*actions\/checkout@v7/);
    assert.match(workflow, /persist-credentials:\s*false/);
    assert.match(workflow, /uses:\s*actions\/setup-node@v7/);
    assert.match(workflow, /node-version:\s*24/);
    assert.match(workflow, /cache:\s*npm/);
    assert.match(
      workflow,
      /cache-dependency-path:\s*\$\{\{\s*env\.WEB_DIR\s*\}\}\/package-lock\.json/,
    );
    assert.match(workflow, /^ {8}run:\s*npm ci\s*$/m);
    assert.match(
      workflow,
      /^ {8}run:\s*npm run build -- --base="\/\$\{GITHUB_REPOSITORY#\*\/\}\/opspilot\/" --outDir dist\/opspilot\s*$/m,
    );
    assert.match(workflow, /uses:\s*actions\/upload-pages-artifact@v5/);
  });

  test("deploy depende do build e publica no ambiente github-pages", () => {
    const workflow = readDeployWorkflow();

    assert.match(workflow, /^ {4}needs:\s*build\s*$/m);
    assert.match(
      workflow,
      /environment:\n {6}name: github-pages\n {6}url:\s*\$\{\{\s*steps\.deployment\.outputs\.page_url\s*\}\}/,
    );
    assert.match(workflow, /uses:\s*actions\/deploy-pages@v5/);
    assert.match(workflow, /id:\s*deployment/);
  });
});

function readReadme(): string {
  return readProjectFile("README.md");
}

describe("README do projeto", () => {
  test("contém as seções obrigatórias documentadas", () => {
    const readme = readReadme();

    for (const heading of [
      "Visão geral",
      "Pré-requisitos",
      "Instalação",
      "Configuração de ambiente",
      "Execução local",
      "Validação",
      "Deploy no GitHub Pages",
      "Integração com a API",
      "Troubleshooting",
    ]) {
      assert.match(
        readme,
        new RegExp(`^##\\s+${heading}\\s*$`, "m"),
        `seção ausente no README: ${heading}`,
      );
    }
  });

  test("documenta instalação, execução local, validação e preview", () => {
    const readme = readReadme();

    for (const command of [
      "npm install",
      "npm --prefix web install",
      "npm run dev",
      "npm run dev:web",
      "npm run test",
      "npm run typecheck",
      "npm run test:web",
      "npm run typecheck:web",
      "npm run build:web",
      "npm run preview:web",
    ]) {
      assert.ok(
        readme.includes(command),
        `comando ausente no README: ${command}`,
      );
    }

    assert.match(readme, /http:\/\/localhost:5173\/opspilot\//);
    assert.match(readme, /http:\/\/localhost:4173\/opspilot\//);
    assert.match(readme, /Node\.js 24 LTS/);
  });

  test("documenta Pages, permissões, gatilhos e URL publicada", () => {
    const readme = readReadme();

    assert.ok(readme.includes(".github/workflows/deploy.yml"));
    assert.ok(!readme.includes(".github/workflows/deploy-web.yml"));
    assert.ok(readme.includes("workflow_dispatch"));
    assert.match(readme, /GitHub Actions/);
    assert.match(readme, /Settings\s*→\s*Pages|Settings\s*->\s*Pages/);
    assert.match(readme, /upload-pages-artifact/);
    assert.match(readme, /deploy-pages/);

    for (const permission of [
      "contents: read",
      "pages: write",
      "id-token: write",
    ]) {
      assert.ok(
        readme.includes(permission),
        `permissão ausente no README: ${permission}`,
      );
    }

    assert.match(readme, /https:\/\/williandias360\.github\.io\/pos-ia\/opspilot\//);
    assert.match(readme, /https:\/\/<owner>\.github\.io\/<repo>\/opspilot\//);
    assert.match(readme, /cancel-in-progress:\s*false/);
  });

  test("documenta URL da API, engrenagem e CORS da origem publicada", () => {
    const readme = readReadme();

    assert.ok(readme.includes("VITE_API_URL"));
    assert.ok(readme.includes("OPSPILOT_CORS_ORIGINS"));
    assert.ok(readme.includes("http://localhost:3000"));
    assert.ok(readme.includes("opspilot.war-room.api-url"));
    assert.match(readme, /https:\/\/williandias360\.github\.io(?!\/)/);
    assert.match(readme, /origem/i);
    assert.match(readme, /sem caminho/i);
  });

  test("não expõe segredos nem orienta leitura ou versionamento de .env", () => {
    const readme = readReadme();

    assert.doesNotMatch(readme, /\bsecrets\s*\./);
    assert.doesNotMatch(readme, /\bsk-[A-Za-z0-9]/);
    assert.doesNotMatch(readme, /\bghp_[A-Za-z0-9]/);
    assert.doesNotMatch(readme, /-----BEGIN [A-Z ]*PRIVATE KEY-----/);
    assert.doesNotMatch(
      readme,
      /(?:cat|less|more|head|tail|printenv|source)\s+[^\n]*\.env/i,
    );
    assert.doesNotMatch(readme, /git\s+add\s+[^\n]*\.env/i);
  });
});

describe("base do Pages e conteúdo do artefato", () => {
  test("vite.config.ts preserva a base local /opspilot/", () => {
    const viteConfig = readProjectFile("web/vite.config.ts");

    assert.match(viteConfig, /base:\s*["']\/opspilot\/["']/);
  });

  test("build do Pages publica em /<repo>/opspilot/", () => {
    const workflow = readDeployWorkflow();

    assert.match(
      workflow,
      /--base="\/\$\{GITHUB_REPOSITORY#\*\/\}\/opspilot\/"/,
    );
    assert.match(workflow, /--outDir\s+dist\/opspilot/);
  });

  test("artefato é limitado a web/dist e não inclui arquivos ocultos", () => {
    const workflow = readDeployWorkflow();

    assert.match(
      workflow,
      /uses:\s*actions\/upload-pages-artifact@v5\n\s+with:\n\s+path:\s*\$\{\{\s*env\.WEB_DIR\s*\}\}\/dist\s*$/m,
    );
    assert.doesNotMatch(workflow, /include-hidden-files:\s*true/);
    assert.doesNotMatch(workflow, /node_modules/);
    assert.doesNotMatch(workflow, /\.env\b/);
    assert.doesNotMatch(workflow, /(^|\s)src\//);
  });
});
