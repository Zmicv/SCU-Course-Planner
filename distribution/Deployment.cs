using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

internal static class Deployment
{
    internal const string Product = "川大选课程序";
    internal const string PlannerArguments = "--app=\"chrome-extension://" + BuildInfo.ExtensionId +
        "/planner.html\" --window-size=1190,970";

    private static readonly string[] Allowed = {
        "planner.ico", "extension/manifest.json", "extension/mark.svg",
        "extension/confirm.js", "extension/launch.js", "extension/panel.js", "extension/plan.js",
        "extension/planner.css", "extension/planner.html", "extension/planner.js", "extension/prepare.js",
        "extension/reader.js", "extension/runner.js", "extension/schedule.js", "extension/worker.js",
        "extension/icon16.png", "extension/icon32.png", "extension/icon48.png", "extension/icon128.png"
    };

    // Only literal package names can become filesystem paths. Read and check every
    // entry before changing the destination, including duplicates and truncation.
    private static Dictionary<string, byte[]> Payload()
    {
        var remaining = new HashSet<string>(Allowed, StringComparer.Ordinal);
        var data = new Dictionary<string, byte[]>(StringComparer.Ordinal);
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("Payload.zip"))
        {
            if (stream == null) throw new InvalidDataException("安装包缺少 Payload.zip，请重新获取安装文件。");
            using (var archive = new ZipArchive(stream, ZipArchiveMode.Read))
            {
                long budget = 16 * 1024 * 1024;
                foreach (var entry in archive.Entries)
                {
                    if (!remaining.Remove(entry.FullName) || entry.Length < 1 || entry.Length > budget)
                        throw new InvalidDataException("安装包中有未知、重复或大小异常的文件。");
                    budget -= entry.Length;
                    using (var reader = new BinaryReader(entry.Open()))
                    {
                        byte[] bytes = reader.ReadBytes((int)entry.Length);
                        if (bytes.Length != entry.Length || reader.BaseStream.ReadByte() != -1)
                            throw new InvalidDataException("安装包内的文件长度不正确。");
                        data.Add(entry.FullName, bytes);
                    }
                }
            }
        }
        if (remaining.Count != 0) throw new InvalidDataException("安装包缺少必要文件，请重新获取安装文件。");
        string json = new UTF8Encoding(false, true).GetString(data["extension/manifest.json"]).TrimStart('\uFEFF');
        var manifest = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json);
        object version, key, options, schema;
        if (manifest == null || !manifest.TryGetValue("version", out version) || !Equals(version, BuildInfo.Version) ||
            !manifest.TryGetValue("key", out key) || !Equals(key, BuildInfo.PublicKey) ||
            !manifest.TryGetValue("manifest_version", out schema) || !Equals(schema, 3) ||
            !manifest.TryGetValue("options_page", out options) || !Equals(options, "planner.html") ||
            !Regex.IsMatch(BuildInfo.Version, @"\A[0-9]{1,5}(?:\.[0-9]{1,5}){0,3}\z"))
            throw new InvalidDataException("扩展清单的版本、密钥或计划页与安装包不一致。");
        return data;
    }

    // Check ancestors as well as the leaf. A junction in a parent folder could
    // otherwise redirect an apparently ordinary new file to another location.
    private static FileAttributes? Attributes(string path)
    {
        FileAttributes value;
        try { value = File.GetAttributes(path); }
        catch (FileNotFoundException) { return null; }
        catch (DirectoryNotFoundException) { return null; }
        if ((value & FileAttributes.ReparsePoint) != 0)
            throw new IOException("为避免写入链接指向的位置，请换用普通文件夹。\n" + path);
        return value;
    }

    private static string Folder(string path, bool create)
    {
        if (String.IsNullOrWhiteSpace(path)) throw new ArgumentException("请选择有效的安装文件夹。");
        var folder = new DirectoryInfo(Path.GetFullPath(path));
        var chain = new Stack<DirectoryInfo>();
        for (var part = folder; part != null; part = part.Parent) chain.Push(part);
        foreach (var part in chain)
        {
            var attr = Attributes(part.FullName);
            if (!attr.HasValue && create)
            {
                Directory.CreateDirectory(part.FullName);
                attr = Attributes(part.FullName);
            }
            if (attr.HasValue && (attr.Value & FileAttributes.Directory) == 0)
                throw new IOException("文件占用了所需的文件夹位置。\n" + part.FullName);
        }
        return folder.FullName;
    }

    private static bool SameBytes(string path, byte[] data)
    {
        using (var file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            if (file.Length != data.Length) return false;
            var buffer = new byte[8192];
            int offset = 0, count;
            while ((count = file.Read(buffer, 0, buffer.Length)) != 0)
            {
                for (int i = 0; i < count; i++)
                    if (buffer[i] != data[offset++]) return false;
            }
            return offset == data.Length;
        }
    }

    internal static string Install(string parent)
    {
        var data = Payload();
        string root = Path.Combine(Folder(parent, false), BuildInfo.Version);
        string extension = Folder(Path.Combine(root, "extension"), false);
        var missing = new List<string>();
        foreach (string name in Allowed)
        {
            string path = Path.Combine(root, name.Replace('/', Path.DirectorySeparatorChar));
            var attr = Attributes(path);
            if (!attr.HasValue) missing.Add(name);
            else if ((attr.Value & FileAttributes.Directory) != 0 || !SameBytes(path, data[name]))
                throw new IOException("安装位置已有内容不同的同名文件，未覆盖。请先核对该文件。\n" + path);
        }
        if (missing.Count == 0) return extension;
        Folder(extension, true);
        foreach (string name in missing)
        {
            string path = Path.Combine(root, name.Replace('/', Path.DirectorySeparatorChar));
            string directory = Folder(Path.GetDirectoryName(path), false);
            string temp = Path.Combine(directory, Guid.NewGuid().ToString("N") + ".tmp");
            var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None);
            try
            {
                using (output) output.Write(data[name], 0, data[name].Length);
                // File.Move on .NET Framework never replaces a concurrent writer.
                File.Move(temp, path);
                temp = null;
            }
            finally { if (temp != null && File.Exists(temp)) File.Delete(temp); }
        }
        return extension;
    }

    internal static string FindEdge()
    {
        foreach (string basePath in new[] {
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
            Environment.GetEnvironmentVariable("ProgramW6432"),
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
        })
        {
            if (String.IsNullOrWhiteSpace(basePath)) continue;
            string exe = Path.Combine(basePath, @"Microsoft\Edge\Application\msedge.exe");
            if (File.Exists(exe)) return Path.GetFullPath(exe);
        }
        throw new FileNotFoundException("未找到 Microsoft Edge。请先安装或修复 Edge，再创建桌面快捷方式。");
    }

    // IShellLinkW and IPersistFile keep paths in UTF-16, independent of the
    // Windows ANSI code page. The COM method order must match shobjidl_core.h.
    [ComImport, Guid("000214F9-0000-0000-C000-000000000046")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellLinkW
    {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int count, IntPtr data, uint flags);
        void GetIDList(out IntPtr item);
        void SetIDList(IntPtr item);
        void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder value, int count);
        void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string value);
        void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder value, int count);
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string value);
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder value, int count);
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string value);
        void GetHotkey(out ushort key);
        void SetHotkey(ushort key);
        void GetShowCmd(out int command);
        void SetShowCmd(int command);
        void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int count, out int index);
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int index);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, uint reserved);
        void Resolve(IntPtr hwnd, uint flags);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string path);
    }

    private static IShellLinkW NewLink()
    {
        var clsid = new Guid("00021401-0000-0000-C000-000000000046");
        return (IShellLinkW)Activator.CreateInstance(Type.GetTypeFromCLSID(clsid, true));
    }

    internal static void SaveLink(string path, string edge, string arguments, string icon)
    {
        var link = NewLink();
        try
        {
            link.SetPath(edge);
            link.SetArguments(arguments);
            link.SetWorkingDirectory(Path.GetDirectoryName(edge));
            link.SetIconLocation(icon, 0);
            link.SetDescription("在 Microsoft Edge 中打开" + Product);
            ((System.Runtime.InteropServices.ComTypes.IPersistFile)link).Save(path, true);
        }
        finally { Marshal.FinalReleaseComObject(link); }
    }

    internal sealed class ShortcutInfo
    {
        internal string Target, Arguments, Description, Icon, Directory;
        internal int IconIndex;
    }

    internal static ShortcutInfo ReadLink(string path)
    {
        var link = NewLink();
        try
        {
            ((System.Runtime.InteropServices.ComTypes.IPersistFile)link).Load(path, 0);
            var data = new ShortcutInfo();
            var buffer = new StringBuilder(32768);
            link.GetPath(buffer, buffer.Capacity, IntPtr.Zero, 0);
            data.Target = buffer.ToString();
            link.GetArguments(buffer.Clear(), buffer.Capacity);
            data.Arguments = buffer.ToString();
            link.GetDescription(buffer.Clear(), buffer.Capacity);
            data.Description = buffer.ToString();
            link.GetWorkingDirectory(buffer.Clear(), buffer.Capacity);
            data.Directory = buffer.ToString();
            link.GetIconLocation(buffer.Clear(), buffer.Capacity, out data.IconIndex);
            data.Icon = buffer.ToString();
            return data;
        }
        finally { Marshal.FinalReleaseComObject(link); }
    }

    private static bool Matches(string path, string edge, string arguments, string icon)
    {
        try
        {
            var link = ReadLink(path);
            return String.Equals(link.Target, edge, StringComparison.OrdinalIgnoreCase) &&
                String.Equals(link.Arguments, arguments, StringComparison.Ordinal) &&
                link.IconIndex == 0 && String.Equals(link.Icon, icon, StringComparison.OrdinalIgnoreCase);
        }
        catch (COMException) { return false; }
        catch (IOException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
    }

    internal static string CreateShortcut(string desktop, string edgeExe, string extensionFolder)
    {
        string directory = Folder(desktop, false);
        string extension = Folder(extensionFolder, false);
        string edge = Path.GetFullPath(edgeExe);
        string icon = Path.Combine(Directory.GetParent(extension).FullName, "planner.ico");
        if (!Directory.Exists(directory)) throw new DirectoryNotFoundException("未找到桌面文件夹。");
        if (!File.Exists(edge) || !String.Equals(Path.GetFileName(edge), "msedge.exe", StringComparison.OrdinalIgnoreCase))
            throw new FileNotFoundException("未找到可用的 Microsoft Edge 程序。");
        if (!Attributes(icon).HasValue || !File.Exists(icon) ||
            !Attributes(Path.Combine(extension, "planner.html")).HasValue ||
            !File.Exists(Path.Combine(extension, "planner.html")))
            throw new FileNotFoundException("图标或计划页缺失，请重新准备扩展文件。");
        if (!Regex.IsMatch(BuildInfo.ExtensionId, @"\A[a-p]{32}\z"))
            throw new InvalidDataException("安装包中的扩展编号无效。");
        string args = PlannerArguments;
        try
        {
            for (int i = 1; i <= 100; i++)
            {
                string name = Product + (i == 1 ? "" : " (" + i + ")") + ".lnk";
                string path = Path.Combine(directory, name);
                var attr = Attributes(path);
                if (attr.HasValue)
                {
                    if ((attr.Value & FileAttributes.Directory) == 0 && Matches(path, edge, args, icon))
                        return path;
                    continue;
                }
                // IPersistFile can overwrite a link. Save to a private temporary name
                // and publish the verified shortcut with a non-replacing move.
                string temp = Path.Combine(directory, Guid.NewGuid().ToString("N") + ".lnk");
                if (Attributes(temp).HasValue) throw new IOException("快捷方式临时文件名冲突，请重试。");
                try
                {
                    SaveLink(temp, edge, args, icon);
                    if (!Matches(temp, edge, args, icon)) throw new IOException("快捷方式验证失败，未写入桌面。");
                    File.Move(temp, path);
                    temp = null;
                    return path;
                }
                finally
                {
                    if (temp != null && File.Exists(temp)) File.Delete(temp);
                }
            }
            throw new IOException("桌面上的同名快捷方式过多，请核对后重试。");
        }
        catch (COMException e)
        {
            throw new IOException("无法创建快捷方式。请检查桌面文件夹的写入权限。", e);
        }
    }
}
