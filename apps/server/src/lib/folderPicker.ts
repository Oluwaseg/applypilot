import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

async function run(command: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(command, args, {
    timeout: 300000,
    maxBuffer: 1024 * 1024,
  });
  return (stdout ?? "").trim();
}

/**
 * Opens the operating system's native folder picker and returns the chosen
 * absolute path, or null when the user cancels or no dialog tool is available.
 */
export async function pickFolder(): Promise<string | null> {
  const platform = process.platform;
  try {
    if (platform === "linux") {
      try {
        const out = await run("zenity", [
          "--file-selection",
          "--directory",
          "--title=Choose resume folder",
        ]);
        if (out) return out;
      } catch {
        // zenity missing or cancelled; try kdialog
      }
      try {
        const out = await run("kdialog", [
          "--getexistingdirectory",
          process.env.HOME || "/",
          "--title",
          "Choose resume folder",
        ]);
        if (out) return out;
      } catch {
        // kdialog missing or cancelled
      }
      return null;
    }

    if (platform === "darwin") {
      const out = await run("osascript", [
        "-e",
        'POSIX path of (choose folder with prompt "Choose resume folder")',
      ]);
      if (!out) return null;
      return out === "/" ? out : out.replace(/\/$/, "");
    }

    if (platform === "win32") {
      const script =
        "Add-Type -AssemblyName System.Windows.Forms; " +
        "$f = New-Object System.Windows.Forms.FolderBrowserDialog; " +
        "$f.Description = 'Choose resume folder'; " +
        "if ($f.ShowDialog() -eq 'OK') { $f.SelectedPath }";
      const out = await run("powershell", ["-NoProfile", "-Command", script]);
      return out || null;
    }

    return null;
  } catch {
    return null;
  }
}