using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

internal static class OfficeExport
{
    [STAThread]
    private static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        if (args.Length != 1 || (args[0] != ".docx" && args[0] != ".xlsx" && args[0] != ".pptx")) return 2;
        string source = Path.GetFullPath("source" + args[0]);
        string output = Path.GetFullPath("result.pdf");
        if (!File.Exists(source) || File.Exists(output)) return 2;
        try { ConvertFile(args[0], source, output); return File.Exists(output) ? 0 : 1; }
        catch (Exception e) { Console.Error.WriteLine(e.GetBaseException().Message); return 1; }
    }

    private static void ConvertFile(string ext, string source, string dest)
    {
        string progId = ext == ".docx" ? "Word.Application" : ext == ".xlsx" ? "Excel.Application" : "PowerPoint.Application";
        bool sharedPowerPoint = ext == ".pptx" && Process.GetProcessesByName("POWERPNT").Length > 0;
        dynamic application = Activator.CreateInstance(Type.GetTypeFromProgID(progId, true));
        dynamic document = null;
        try
        {
            switch (ext)
            {
                case ".docx":
                    document = application.Documents.Open(source, ConfirmConversions: false, ReadOnly: true, AddToRecentFiles: false, Visible: false);
                    document.ExportAsFixedFormat(dest, 17);
                    break;
                case ".xlsx":
                    document = application.Workbooks.Open(source, UpdateLinks: 0, ReadOnly: true, AddToMru: false);
                    document.ExportAsFixedFormat(0, dest);
                    break;
                case ".pptx":
                    document = application.Presentations.Open(source, -1, 0, 0);
                    document.SaveAs(dest, 32);
                    break;
            }
        }
        finally
        {
            try
            {
                if (document != null)
                {
                    if (ext == ".pptx") document.Close(); else document.Close(false);
                    Marshal.FinalReleaseComObject((object)document);
                }
            }
            finally
            {
                int remaining = ext == ".docx" ? application.Documents.Count : ext == ".xlsx" ? application.Workbooks.Count : application.Presentations.Count;
                if (remaining == 0 && !sharedPowerPoint) application.Quit();
                Marshal.FinalReleaseComObject((object)application);
            }
        }
    }
}
