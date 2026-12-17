/**
 * The `oxide-validate` executable (v0.9.0). See cli/run.ts.
 */
import { runCli } from './cli/run';

runCli(process.argv.slice(2), {
  cwd: process.cwd(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
}).then(
  (code) => {
    // Let pending output drain; never process.exit() with data still buffered.
    process.exitCode = code;
  },
  (err: unknown) => {
    process.stderr.write(
      `oxide-validate: internal error: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`,
    );
    process.exitCode = 2;
  },
);
