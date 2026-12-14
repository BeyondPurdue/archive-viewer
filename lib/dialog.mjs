// Native folder dialogs for the local viewer: macOS AppleScript, Windows PowerShell, Linux zenity or kdialog.
// Resolves to the chosen path, null when cancelled, or undefined when this computer has no dialog tool.
import { spawn } from 'node:child_process';
import os from 'node:os';

const run = (cmd, args) => new Promise((ok) => {
  let out = '';
  const p = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  p.stdout.on('data', (d) => { out += d; });
  p.on('error', () => ok({ missing: true }));
  p.on('close', (code) => ok({ code, out: out.trim() }));
});

export async function chooseFolder(prompt) {
  if (process.platform === 'darwin') {
    // activate first so the dialog comes to the front of the browser
    const r = await run('osascript', ['-e', 'activate', '-e', `POSIX path of (choose folder with prompt ${JSON.stringify(prompt)})`]);
    return r.missing ? undefined : r.code === 0 && r.out ? r.out : null;
  }
  if (process.platform === 'win32') {
    const p = prompt.replace(/'/g, "''");
    const r = await run('powershell.exe', ['-NoProfile', '-STA', '-Command',
      `Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.Form; $f.TopMost = $true; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = '${p}'; $d.ShowNewFolderButton = $false; if ($d.ShowDialog($f) -eq 'OK') { $d.SelectedPath }`]);
    return r.missing ? undefined : r.out || null;
  }
  for (const [c, a] of [['zenity', ['--file-selection', '--directory', `--title=${prompt}`]], ['kdialog', ['--getexistingdirectory', os.homedir(), '--title', prompt]]]) {
    const r = await run(c, a);
    if (!r.missing) return r.code === 0 && r.out ? r.out : null;
  }
  return undefined;
}
