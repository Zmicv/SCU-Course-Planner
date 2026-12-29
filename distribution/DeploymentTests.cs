using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Reflection;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

// Standalone console tests. Build with Deployment.cs, generated BuildInfo.cs and
// /resource:Payload.zip,Payload.zip. No desktop API, browser launch or network.
internal static class DeploymentTests
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateFile(string path, uint access, uint share,
        IntPtr security, uint mode, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool DeviceIoControl(SafeFileHandle file, uint control, byte[] input, int size,
        IntPtr output, uint length, out uint written, IntPtr overlapped);

    private static void Check(bool ok, string description)
    {
        if (!ok) throw new InvalidOperationException(description);
    }

    private static void Reject(Action action, string description)
    {
        try { action(); }
        catch (IOException) { return; }
        throw new InvalidOperationException(description);
    }

    private static string VerifyInstall(string root)
    {
        string parent = Path.Combine(root, "安装目录 1");
        string version = Path.Combine(parent, BuildInfo.Version);
        string folder = Deployment.Install(parent);
        Check(folder == Path.Combine(version, "extension"), "安装目录不正确");
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("Payload.zip"))
        using (var zip = new ZipArchive(stream, ZipArchiveMode.Read))
        {
            Check(zip.Entries.Count == 19 && Directory.GetFiles(version, "*", SearchOption.AllDirectories).Length == 19,
                "安装文件数量不正确");
            foreach (var entry in zip.Entries)
            using (var content = new MemoryStream())
            using (var source = entry.Open())
            {
                source.CopyTo(content);
                Check(File.ReadAllBytes(Path.Combine(version, entry.FullName)).SequenceEqual(content.ToArray()),
                    "文件内容不匹配 " + entry.FullName);
            }
        }
        string manifest = Path.Combine(folder, "manifest.json");
        var sentinel = new DateTime(2014, 2, 3, 4, 5, 6, DateTimeKind.Utc);
        File.SetLastWriteTimeUtc(manifest, sentinel);
        Check(Deployment.Install(parent) == folder && File.GetLastWriteTimeUtc(manifest) == sentinel,
            "重复安装修改了已有清单");

        string other = Path.Combine(root, "含冲突文件");
        string target = Path.Combine(other, BuildInfo.Version, "extension");
        Directory.CreateDirectory(target);
        string collision = Path.Combine(target, "icon128.png");
        File.WriteAllText(collision, "保留已有内容");
        Reject(() => Deployment.Install(other), "不同内容应拒绝安装");
        Check(File.ReadAllText(collision) == "保留已有内容" &&
            Directory.GetFiles(other, "*", SearchOption.AllDirectories).Length == 1, "未预检完整目录就写入了文件");
        Console.WriteLine("PASS  安装目录、内嵌文件校验、幂等与同名冲突");
        return folder;
    }

    private static void VerifyReparse(string root)
    {
        string parent = Path.Combine(root, "链接测试");
        string redirected = Directory.CreateDirectory(Path.Combine(root, "仅测试目标")).FullName;
        Directory.CreateDirectory(parent);
        string link = Path.Combine(parent, BuildInfo.Version);
        // Use a local NTFS junction between two owned temporary directories.
        // Unlike symbolic links, junctions do not require developer mode or elevation.
        Directory.CreateDirectory(link);
        try
        {
            using (var handle = CreateFile(link, 0x40000000, 0, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero))
            using (var buffer = new MemoryStream())
            using (var writer = new BinaryWriter(buffer))
            {
                Check(!handle.IsInvalid, "无法打开测试目录");
                byte[] target = Encoding.Unicode.GetBytes(@"\??\" + redirected);
                byte[] display = Encoding.Unicode.GetBytes(redirected);
                writer.Write(0xA0000003u); // IO_REPARSE_TAG_MOUNT_POINT
                writer.Write((ushort)(12 + target.Length + display.Length));
                writer.Write((ushort)0);
                writer.Write((ushort)0);
                writer.Write((ushort)target.Length);
                writer.Write((ushort)(target.Length + 2));
                writer.Write((ushort)display.Length);
                writer.Write(target); writer.Write((ushort)0);
                writer.Write(display); writer.Write((ushort)0);
                uint unused;
                if (!DeviceIoControl(handle, 0x900A4, buffer.ToArray(), (int)buffer.Length,
                    IntPtr.Zero, 0, out unused, IntPtr.Zero))
                    throw new IOException("创建测试目录联接失败，错误码 " + Marshal.GetLastWin32Error());
            }
            Check((File.GetAttributes(link) & FileAttributes.ReparsePoint) != 0, "测试目录未成为重解析点");
            Reject(() => Deployment.Install(parent), "安装不能穿过重解析点");
            Check(Directory.GetFileSystemEntries(redirected).Length == 0, "错误地写入了链接目标");
        }
        finally { Directory.Delete(link); }
        Console.WriteLine("PASS  拒绝重解析点");
    }

    private static void VerifyShortcut(string root, string extension)
    {
        string desktop = Directory.CreateDirectory(Path.Combine(root, "测试桌面")).FullName;
        string edge = Deployment.FindEdge();
        Check(File.Exists(edge) && Path.GetFileName(edge).Equals("msedge.exe", StringComparison.OrdinalIgnoreCase),
            "未找到 Edge 程序");
        string first = Deployment.CreateShortcut(desktop, edge, extension);
        Check(first == Path.Combine(desktop, "川大选课程序.lnk"), "快捷方式名称或目录错误");
        byte[] original = File.ReadAllBytes(first);
        Check(Deployment.CreateShortcut(desktop, edge, extension) == first &&
            File.ReadAllBytes(first).SequenceEqual(original), "重复创建快捷方式应复用已有文件");

        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
        dynamic link = null;
        try
        {
            link = shell.CreateShortcut(first);
            string arguments = "--app=\"chrome-extension://" + BuildInfo.ExtensionId + "/planner.html\" --window-size=1190,970";
            string icon = Path.Combine(Directory.GetParent(extension).FullName, "planner.ico");
            Check(String.Equals((string)link.TargetPath, edge, StringComparison.OrdinalIgnoreCase), "目标不是 Edge");
            Check((string)link.Arguments == arguments, "启动参数不匹配");
            Check((string)link.Description == "在 Microsoft Edge 中打开川大选课程序", "快捷方式描述不匹配");
            Check(((string)link.IconLocation).Replace(", ", ",").Equals(icon + ",0", StringComparison.OrdinalIgnoreCase),
                "图标路径不匹配");
            // Simulate an unrelated existing Edge shortcut using only the test folder.
            link.Arguments = "--new-window";
            link.Save();
        }
        finally
        {
            if (link != null) Marshal.FinalReleaseComObject(link);
            Marshal.FinalReleaseComObject(shell);
        }
        byte[] foreign = File.ReadAllBytes(first);
        string next = Deployment.CreateShortcut(desktop, edge, extension);
        Check(first != next && Path.GetDirectoryName(next) == desktop && File.Exists(next), "没有另取快捷方式名称");
        Check(Deployment.CreateShortcut(desktop, edge, extension) == next, "备用快捷方式未复用");
        Check(File.ReadAllBytes(first).SequenceEqual(foreign) && Directory.GetFiles(desktop).Length == 2,
            "覆盖了其他快捷方式或残留临时文件");
        Console.WriteLine("PASS  Edge 路径、快捷方式目标、参数、图标、重复创建和同名冲突");
    }

    [STAThread]
    private static int Main()
    {
        string root = Path.Combine(Path.GetFullPath(Path.GetTempPath()), "ScuDeployTest-" + Guid.NewGuid().ToString("N"));
        if (Directory.Exists(root) || File.Exists(root)) throw new IOException("测试路径已存在");
        Directory.CreateDirectory(root);
        try
        {
            string extension = VerifyInstall(root);
            VerifyReparse(root);
            VerifyShortcut(root, extension);
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error);
            return 1;
        }
        finally { Directory.Delete(root, true); }
    }
}
