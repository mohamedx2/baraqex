#!/usr/bin/env node

import { Command } from 'commander';
import inquirer from 'inquirer';
import chalk from 'chalk';
import gradient from 'gradient-string';
import path from 'path';
import fs from 'fs-extra';
import { fileURLToPath } from 'url';
import { exec } from 'child_process';
import { promisify } from 'util';
import boxen from 'boxen';
import terminalLink from 'terminal-link';
import updateNotifier from 'update-notifier';
import ora from 'ora';
import figlet from 'figlet';

// Convert to ESM-friendly __dirname equivalent
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const execAsync = promisify(exec);

import { registerAppCommands } from './commands/app.js';
import { registerGeneratorCommands } from './commands/generators.js';
import { registerToolCommands, doctor, routes, analyze, bench, info } from './commands/tools.js';

// Check for package updates (never for runtime/build commands or in CI/production)
const QUIET_COMMANDS = ['dev', 'build', 'start', 'export', 'docker', 'routes', 'analyze', 'bench', 'info', 'doctor'];
if (!QUIET_COMMANDS.includes(process.argv[2]) && !process.env.CI && process.env.NODE_ENV !== 'production') try {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const notifier = updateNotifier({ pkg, updateCheckInterval: 1000 * 60 * 60 * 24 });
  
  if (notifier.update) {
    const updateMessage = boxen(
      `Update available: ${chalk.dim(notifier.update.current)} → ${chalk.green(notifier.update.latest)}\n` +
      `Run ${chalk.cyan('npm i -g baraqex')} to update`,
      {
        padding: 1,
        margin: 1,
        borderStyle: 'round',
        borderColor: 'cyan'
      }
    );
    console.log(updateMessage);
  }
} catch (error) {
  // Silently continue if update check fails
}

// CLI instance
const program = new Command();

// Create beautiful ASCII art banner with gradient colors
const displayBanner = () => {
  const titleText = figlet.textSync('Baraqex', { 
    font: 'Standard',
    horizontalLayout: 'default',
    verticalLayout: 'default' 
  });
  
  console.log('\n' + gradient.pastel.multiline(titleText));
  
  console.log(boxen(
    `${chalk.bold('A powerful full-stack framework for modern web development')}\n\n` +
    `${chalk.dim('Version:')} ${chalk.cyan(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version)}\n` +
    `${chalk.dim('Website:')} ${terminalLink('www.baraqex.tech', 'https://www.baraqex.tech')}\n` +
    `${chalk.dim('Documentation:')} ${terminalLink('GitHub', 'https://github.com/mohamedx2/baraqex')}`,
    {
      padding: 1,
      margin: { top: 1, bottom: 1 },
      borderStyle: 'round',
      borderColor: 'cyan'
    }
  ));
};

// Version and description
program
  .name('baraqex')
  .description('CLI for Baraqex - A powerful full-stack framework for modern web development')
  .version(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version);

// Helper for creating visually consistent sections
const createSection = (title) => {
  console.log('\n' + chalk.bold.cyan(`◆ ${title}`));
  console.log(chalk.cyan('─'.repeat(60)) + '\n');
};

// Check Node/npm against the "engines" field of baraqex's package.json
async function checkDependencies() {
  const spinner = ora({ text: 'Checking environment...', spinner: 'dots', color: 'cyan' }).start();
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const requiredNode = String(pkg.engines?.node ?? '>=18').replace(/[^\d.]/g, '') || '18.0.0';
  const nodeVersion = process.versions.node;
  if (compareVersions(nodeVersion, requiredNode) < 0) {
    spinner.fail(`Node.js ${requiredNode}+ required, but found ${nodeVersion}`);
    console.log(chalk.yellow(`Please upgrade Node.js: ${terminalLink('https://nodejs.org', 'https://nodejs.org')}`));
    return false;
  }
  let npmVersion = null;
  try {
    npmVersion = (await execAsync('npm --version')).stdout.trim();
  } catch {
    // npm is only needed to install dependencies afterwards
  }
  spinner.succeed(`Environment ready: Node ${chalk.green(nodeVersion)}${npmVersion ? `, npm ${chalk.green(npmVersion)}` : chalk.yellow(', npm not found')}`);
  return true;
}

// Compare versions helper
function compareVersions(a, b) {
  const aParts = a.split('.').map(Number);
  const bParts = b.split('.').map(Number);
  
  for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
    const aVal = aParts[i] || 0;
    const bVal = bParts[i] || 0;
    
    if (aVal > bVal) return 1;
    if (aVal < bVal) return -1;
  }
  
  return 0;
}

// Templates are read from templates/*/package.json, so the list always matches what ships.
// A template is "current" when it depends on the same major version of baraqex as this CLI.
const DEFAULT_TEMPLATE = 'app';

function listTemplates() {
  const templatesPath = path.join(__dirname, '..', 'templates');
  const cliMajor = Number(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version.split('.')[0]);
  return fs.readdirSync(templatesPath)
    .filter((name) => fs.existsSync(path.join(templatesPath, name, 'package.json')))
    .map((name) => {
      const pkg = fs.readJsonSync(path.join(templatesPath, name, 'package.json'));
      const range = pkg.dependencies?.baraqex ?? '';
      const m = range.match(/(\d+)/);
      const current = Boolean(m) && Number(m[1]) === cliMajor;
      return {
        name,
        description: pkg.description || 'No description',
        current,
        dependsOn: Object.keys(pkg.dependencies ?? {}),
        scripts: pkg.scripts ?? {},
      };
    })
    .sort((a, b) => (a.name === DEFAULT_TEMPLATE ? -1 : b.name === DEFAULT_TEMPLATE ? 1 : Number(b.current) - Number(a.current) || a.name.localeCompare(b.name)));
}

function describeTemplate(t) {
  return t.current ? t.description : `${t.description} ${chalk.yellow('(legacy: not updated for this version)')}`;
}

async function chooseTemplate() {
  const templates = listTemplates();
  const { template } = await inquirer.prompt([
    {
      type: 'list',
      name: 'template',
      message: chalk.green('Select a project template:'),
      choices: templates.map((t) => ({
        name: `${chalk.bold(t.name)}${t.name === DEFAULT_TEMPLATE ? chalk.green(' (recommended)') : ''}  ${chalk.dim(describeTemplate(t))}`,
        value: t.name,
        short: t.name,
      })),
      default: DEFAULT_TEMPLATE,
      loop: false,
      pageSize: 12,
    },
  ]);
  return template;
}

// Create a new project with enhanced visuals and status updates
async function createProject(projectName, options) {
  displayBanner();
  createSection('Project Setup');

  if (!projectName) {
    const answers = await inquirer.prompt([
      {
        type: 'input',
        name: 'projectName',
        message: chalk.green('What is your project name?'),
        default: 'my-baraqex-app',
        validate: input =>
          /^[a-z0-9-_]+$/.test(input)
            ? true
            : 'Project name can only contain lowercase letters, numbers, hyphens, and underscores'
      }
    ]);
    projectName = answers.projectName;
  }

  if (!await checkDependencies()) return;

  const available = listTemplates();
  let template = options.template || (options.yes ? DEFAULT_TEMPLATE : await chooseTemplate());
  const chosen = available.find((t) => t.name === template);
  if (!chosen) {
    console.error(chalk.red(`✖ Unknown template "${template}". Available: ${available.map((t) => t.name).join(', ')}`));
    process.exitCode = 1;
    return;
  }

  const targetDir = path.resolve(projectName);
  const templateDir = path.join(__dirname, '..', 'templates', template);

  if (fs.existsSync(targetDir) && fs.readdirSync(targetDir).length > 0) {
    if (options.yes) {
      console.error(chalk.red(`✖ ${projectName} exists and is not empty`));
      process.exitCode = 1;
      return;
    }
    const answers = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'overwrite',
        message: chalk.yellow(`Directory ${projectName} already exists. Overwrite?`),
        default: false
      }
    ]);
    if (!answers.overwrite) {
      console.log(chalk.red('✖ Operation cancelled'));
      return;
    }
  }

  // Multi-step execution with progress reporting
  console.log(chalk.dim('\nCreating your new project...'));
  
  // Step 1: Create directory
  const step1 = ora({text: 'Creating project directory', color: 'cyan'}).start();
  try {
    await fs.ensureDir(targetDir);
    step1.succeed();
  } catch (error) {
    step1.fail();
    console.error(chalk.red(`Error creating directory: ${error.message}`));
    return;
  }
  
  // Step 2: Copy template files
  const step2 = ora({text: 'Copying template files', color: 'cyan'}).start();
  try {
    const skip = new Set(['node_modules', 'dist', '.baraqex', 'package-lock.json']);
    await fs.copy(templateDir, targetDir, {
      overwrite: true,
      filter: (src) => !skip.has(path.basename(src)),
    });
    // npm strips .gitignore from published packages, so templates ship it as _gitignore
    const gi = path.join(targetDir, '_gitignore');
    if (fs.existsSync(gi)) await fs.move(gi, path.join(targetDir, '.gitignore'), { overwrite: true });
    step2.succeed();
  } catch (error) {
    step2.fail();
    console.error(chalk.red(`Error copying files: ${error.message}`));
    return;
  }
  
  // Step 3: Update package.json
  const step3 = ora({text: 'Configuring package.json', color: 'cyan'}).start();
  try {
    const pkgJsonPath = path.join(targetDir, 'package.json');
    if (fs.existsSync(pkgJsonPath)) {
      const pkgJson = await fs.readJson(pkgJsonPath);
      pkgJson.name = path.basename(targetDir);
      // Pin the framework to the version of this CLI
      if (chosen.current) pkgJson.dependencies = { ...pkgJson.dependencies, baraqex: `^${JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version}` };
      // Docker image tags in the template follow the project name
      for (const [k, v] of Object.entries(pkgJson.scripts ?? {})) pkgJson.scripts[k] = v.replaceAll('baraqex-app', pkgJson.name);
      await fs.writeJson(pkgJsonPath, pkgJson, { spaces: 2 });
      const compose = path.join(targetDir, 'docker-compose.yml');
      if (fs.existsSync(compose)) fs.writeFileSync(compose, fs.readFileSync(compose, 'utf8').replaceAll('baraqex-app', pkgJson.name));
      step3.succeed();
    } else {
      step3.warn('No package.json found in template');
    }
  } catch (error) {
    step3.fail();
    console.error(chalk.red(`Error updating package.json: ${error.message}`));
    return;
  }
  
  let installed = false;
  if (options.install) {
    const step4 = ora({ text: 'Installing dependencies (npm install)', color: 'cyan' }).start();
    try {
      await execAsync('npm install', { cwd: targetDir });
      installed = true;
      step4.succeed();
    } catch (error) {
      step4.fail(`npm install failed: ${error.message.split('\n')[0]}`);
    }
  }

  const steps = [`cd ${projectName}`];
  if (!installed) steps.push('npm install');
  if (chosen.scripts.dev) steps.push('npm run dev');
  else if (chosen.scripts.start) steps.push('npm start');
  const extra = [
    chosen.scripts.build && `npm run build      ${chalk.dim('production build')}`,
    chosen.scripts.start && chosen.scripts.build && `npm start          ${chalk.dim('serve the build')}`,
    chosen.scripts.export && `npm run export     ${chalk.dim('static site')}`,
    chosen.scripts.test && `npm test           ${chalk.dim('run tests')}`,
    chosen.scripts['docker:build'] && `npm run docker:build`,
  ].filter(Boolean);

  console.log('\n' + boxen(
    `${chalk.bold.green('Project created successfully!')}\n\n` +
    `${chalk.bold('Project:')} ${chalk.cyan(projectName)}\n` +
    `${chalk.bold('Template:')} ${chalk.cyan(template)}\n` +
    `${chalk.bold('Location:')} ${chalk.cyan(targetDir)}\n\n` +
    `${chalk.bold.yellow('Next steps:')}\n` +
    steps.map((c, i) => `  ${chalk.dim(`${i + 1}.`)} ${chalk.cyan(c)}`).join('\n') +
    (extra.length ? `\n\n${chalk.bold('Also available:')}\n` + extra.map((c) => `  ${chalk.cyan(c)}`).join('\n') : ''),
    { padding: 1, margin: 1, borderStyle: 'round', borderColor: 'green' }
  ));
}

// Dashboard when no commands are specified: built from the registered commands
function showDashboard() {
  displayBanner();
  const groups = [
    ['Start', ['create']],
    ['Develop', ['dev', 'add:page', 'add:api', 'add:component', 'add:wasm', 'routes']],
    ['Ship', ['build', 'start', 'export', 'docker']],
    ['Inspect', ['doctor', 'analyze', 'bench', 'info', 'dev:tools']],
  ];
  const byName = new Map(program.commands.map((c) => [c.name(), c]));
  for (const [title, names] of groups) {
    console.log(chalk.bold.cyan(`\n${title}`));
    for (const n of names) {
      const cmd = byName.get(n);
      if (cmd) console.log(`  ${chalk.green(`baraqex ${n}`.padEnd(24))} ${chalk.dim(cmd.description())}`);
    }
  }
  console.log(`\n${chalk.dim('Run')} ${chalk.yellow('baraqex <command> --help')} ${chalk.dim('for options.')}\n`);
}

registerAppCommands(program);

// Register commands with improved descriptions
registerGeneratorCommands(program);
registerToolCommands(program);

program
  .command('create [name]')
  .description('Create a new Baraqex project')
  .option('-t, --template <template>', `Template (default: ${DEFAULT_TEMPLATE}; see the list with no flag)`)
  .option('-y, --yes', 'Use defaults, no prompts')
  .option('-i, --install', 'Run npm install after creating')
  .action(createProject);

program
  .command('add:wasm [name]')
  .description('Create a new WebAssembly module with Go')
  .option('-p, --path <path>', 'Path where the Go WASM module should be created')
  .option('-y, --yes', 'Use defaults (name gomodule, path src/wasm)')
  .action(async (moduleName, options) => {
    displayBanner();
    createSection('Create Go WASM Module');

    const goInstalled = await checkGo();
    if (!goInstalled) {
      console.log(chalk.red('Go must be installed to create WASM modules.'));
      console.log(chalk.yellow(`Please install Go from ${terminalLink('https://golang.org/dl/', 'https://golang.org/dl/')}`));
      return;
    }

    if (!moduleName && options.yes) moduleName = 'gomodule';
    if (moduleName && !/^[a-z0-9-_]+$/.test(moduleName)) {
      console.error(chalk.red('Module name can only contain lowercase letters, numbers, hyphens, and underscores'));
      process.exitCode = 1;
      return;
    }
    if (!moduleName) {
      const answers = await inquirer.prompt([
        {
          type: 'input',
          name: 'moduleName',
          message: chalk.green('What is your WASM module name?'),
          default: 'gomodule',
          validate: input =>
            /^[a-z0-9-_]+$/.test(input)
              ? true
              : 'Module name can only contain lowercase letters, numbers, hyphens, and underscores'
        }
      ]);
      moduleName = answers.moduleName;
    }

    let modulePath = options.path ?? (options.yes ? 'src/wasm' : undefined);
    if (!modulePath) {
      const answers = await inquirer.prompt([
        {
          type: 'input',
          name: 'path',
          message: chalk.green('Where do you want to create this Go WASM module?'),
          default: 'src/wasm',
          validate: input => /^[a-zA-Z0-9-_/\\]+$/.test(input)
            ? true
            : 'Path can only contain letters, numbers, slashes, hyphens and underscores'
        }
      ]);
      modulePath = answers.path;
    }

    const spinner = ora({
      text: `Creating Go WASM module ${moduleName}...`,
      color: 'cyan'
    }).start();

    try {
      const fullPath = path.join(process.cwd(), modulePath);
      await fs.ensureDir(fullPath);

      const sourceFile = path.join(__dirname, '..', 'templates', 'go', 'example.go');
      const destFile = path.join(fullPath, `${moduleName}.go`);

      if (fs.existsSync(sourceFile)) {
        await fs.copy(sourceFile, destFile);
      } else {
        await fs.writeFile(destFile, `package main

import "syscall/js"

func add(this js.Value, args []js.Value) interface{} {
    return args[0].Int() + args[1].Int()
}

func main() {
    c := make(chan struct{})
    js.Global().Set("goAdd", js.FuncOf(add))
    <-c
}
`);
      }

      const buildBatFile = path.join(fullPath, 'build.bat');
      const buildShFile = path.join(fullPath, 'build.sh');

      await fs.writeFile(buildBatFile, `@echo off
echo Building ${moduleName} Go WASM module...
set GOOS=js
set GOARCH=wasm
go build -o ${moduleName}.wasm ${moduleName}.go
if %ERRORLEVEL% NEQ 0 (
    echo Error: Failed to build Go WASM module
    exit /b 1
)
for /f "tokens=*" %%g in ('go env GOROOT') do (set GOROOT=%%g)
copy "%GOROOT%\\misc\\wasm\\wasm_exec.js" .
echo Build complete!
`);

      await fs.writeFile(buildShFile, `#!/bin/bash
echo "Building ${moduleName} Go WASM module..."
GOOS=js GOARCH=wasm go build -o ${moduleName}.wasm ${moduleName}.go
if [ $? -ne 0 ]; then
    echo "Error: Failed to build Go WASM module"
    exit 1
fi
GOROOT=$(go env GOROOT)
cp "$GOROOT/misc/wasm/wasm_exec.js" .
echo "Build complete!"
`);

      try { await fs.chmod(buildShFile, 0o755); } catch (e) {}

      spinner.succeed(`Go WASM module created at ${chalk.green(fullPath)}`);

      console.log(boxen(
        `${chalk.bold.green('Go WASM Module Created Successfully!')}\n\n` +
        `${chalk.bold('To build the WASM module:')}\n` +
        chalk.cyan(`  cd ${path.relative(process.cwd(), fullPath)}\n`) +
        chalk.cyan(`  ${process.platform === 'win32' ? 'build.bat' : './build.sh'}\n\n`) +
        `${chalk.bold('To use in your code:')}\n` +
        chalk.cyan(`import { loadGoWasm } from 'baraqex';\n\n`) +
        chalk.cyan(`const wasm = await loadGoWasm('/${path.basename(modulePath)}/${moduleName}.wasm');\n`) +
        chalk.cyan(`const result = wasm.functions.goAdd(5, 7);\n`),
        { padding: 1, margin: 1, borderStyle: 'round', borderColor: 'green' }
      ));
    } catch (error) {
      spinner.fail(`Failed to create Go WASM module`);
      console.error(chalk.red(`Error: ${error.message}`));
    }
  });

async function checkGo() {
  try {
    await execAsync('go version');
    return true;
  } catch (error) {
    return false;
  }
}

program
  .command('dev:tools')
  .description('Interactive menu for the project tools (doctor, routes, analyze, bench, info)')
  .action(async () => {
    const { tool } = await inquirer.prompt([
      {
        type: 'list',
        name: 'tool',
        message: chalk.green('Select a tool:'),
        choices: [
          { name: 'doctor   Check the project setup', value: 'doctor' },
          { name: 'routes   List pages and API routes', value: 'routes' },
          { name: 'analyze  Client bundle sizes from the last build', value: 'analyze' },
          { name: 'bench    Measure SSR speed on this machine', value: 'bench' },
          { name: 'info     Environment and versions', value: 'info' },
        ],
        loop: false,
      },
    ]);
    await { doctor, routes, analyze, bench, info }[tool]();
  });

// Default command when no arguments
if (process.argv.length <= 2) {
  showDashboard();
} else {
  program.parse(process.argv);
}