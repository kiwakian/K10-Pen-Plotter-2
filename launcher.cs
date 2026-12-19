using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal static class Launcher
{
    [STAThread]
    private static void Main()
    {
        try
        {
            string directory = AppDomain.CurrentDomain.BaseDirectory;
            string page = Path.Combine(directory, "index.html");
            if (!File.Exists(page)) throw new FileNotFoundException("The application files are missing.", page);
            string[] candidates = {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Microsoft\Edge\Application\msedge.exe")
            };
            string edge = Array.Find(candidates, File.Exists);
            if (edge == null) throw new FileNotFoundException("Microsoft Edge is required for the desktop window.");
            string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"K10Plotter\WindowProfile");
            Directory.CreateDirectory(profile);
            string uri = new Uri(page).AbsoluteUri;
            ProcessStartInfo info = new ProcessStartInfo();
            info.FileName = edge;
            info.UseShellExecute = false;
            info.Arguments = "--app=\"" + uri + "\" --user-data-dir=\"" + profile + "\" --no-first-run --no-default-browser-check";
            Process.Start(info);
        }
        catch (Exception ex)
        {
            MessageBox.Show(ex.Message, "K10 Plotter", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
