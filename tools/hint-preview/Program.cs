using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;

// DirectWrite COM slots and structures follow dwrite.h. Only use the supplied
// CFF file; nominal glyph indices let us compare rasterization without fallback.
unsafe class HintPreview {
  [DllImport("dwrite.dll")]
  static extern int DWriteCreateFactory(uint type, in Guid iid, out nint factory);
  [DllImport("gdi32.dll")]
  static extern bool PatBlt(nint hdc, int x, int y, int w, int h, uint op);
  [DllImport("gdi32.dll")]
  static extern bool BitBlt(nint hdc, int x, int y, int w, int h, nint src, int sx, int sy, uint op);

  [StructLayout(LayoutKind.Sequential)]
  struct GlyphRun {
    public nint face;
    public float size;
    public uint count;
    public ushort* indices;
    public float* advances;
    public nint offsets;
    public uint sideways, bidi;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct Metrics {
    public int left;
    public uint width;
    public int right, top;
    public uint height;
    public int bottom, origin;
  }

  static void* Slot(nint instance, int slot) => (*(void***)instance)[slot];
  static void Check(int hr) => Marshal.ThrowExceptionForHR(hr);

  static nint factory, parameters, gdi;
  const string Sample = "Il1| 0OQ 8B rn m @#{} != ===  田目日月國體鬱警察器赢 永東海张城圆角编程字体  あいうえお アイウエオ 한글";

  static nint Open(string file) {
    if (!File.Exists(file)) throw new FileNotFoundException(file);
    nint reference, face;
    fixed (char* path = file)
      Check(((delegate* unmanaged[Stdcall]<nint,char*,nint,nint*,int>)Slot(factory,7))(factory,path,0,&reference));
    try {
      // DWRITE_FONT_FACE_TYPE_CFF = 0, no synthetic bold or italic.
      Check(((delegate* unmanaged[Stdcall]<nint,int,uint,nint*,uint,uint,nint*,int>)Slot(factory,9))(factory,0,1,&reference,0,0,&face));
      return face;
    } finally {
      Marshal.Release(reference);
    }
  }

  static Bitmap Render(nint face, int size, int w, int h) {
    var chars = Array.ConvertAll(Sample.ToCharArray(), ch => (uint)ch);
    uint n = (uint)chars.Length;
    ushort* ids = stackalloc ushort[chars.Length];
    fixed (uint* cp = chars)
      Check(((delegate* unmanaged[Stdcall]<nint,uint*,uint,ushort*,int>)Slot(face,11))(face,cp,n,ids));
    var fontMetrics = stackalloc ushort[10];
    ((delegate* unmanaged[Stdcall]<nint,ushort*,void>)Slot(face,8))(face,fontMetrics);
    Metrics* gm = stackalloc Metrics[chars.Length];
    Check(((delegate* unmanaged[Stdcall]<nint,ushort*,uint,Metrics*,int,int>)Slot(face,10))(face,ids,n,gm,0));
    float* advances = stackalloc float[chars.Length];
    float width = 0;
    for (int i=0;i<chars.Length;i++) {
      if (ids[i] == 0) throw new Exception($"Missing U+{chars[i]:X4}");
      advances[i] = (float)gm[i].width * size / fontMetrics[0];
      width += advances[i];
    }
    if (width+8>w) throw new Exception($"Need {width+8} pixels");
    var run = new GlyphRun { face=face, size=size, count=n, indices=ids, advances=advances };
    nint target;
    Check(((delegate* unmanaged[Stdcall]<nint,nint,int,int,nint*,int>)Slot(gdi,7))(gdi,0,w,h,&target));
    try {
      Check(((delegate* unmanaged[Stdcall]<nint,float,int>)Slot(target,6))(target,1));
      nint dc = ((delegate* unmanaged[Stdcall]<nint,nint>)Slot(target,4))(target);
      if (!PatBlt(dc,0,0,w,h,0x00FF0062)) throw new Exception("White fill failed");
      int* box = stackalloc int[4];
      // DWRITE_MEASURING_MODE_NATURAL, primary monitor rendering parameters.
      Check(((delegate* unmanaged[Stdcall]<nint,float,float,int,GlyphRun*,nint,uint,int*,int>)Slot(target,3))
        (target,4,(h-size)/2+MathF.Round(size*0.85f,MidpointRounding.AwayFromZero),0,&run,parameters,0,box));
      if (box[0]<0 || box[1]<0 || box[2]>w || box[3]>h || box[0]>=box[2]) throw new Exception("Glyph run clipped or empty");
      var image = new Bitmap(w,h,PixelFormat.Format24bppRgb);
      using var g = Graphics.FromImage(image);
      var dest = g.GetHdc();
      try {
        if (!BitBlt(dest,0,0,w,h,dc,0,0,0x00CC0020)) throw new Exception("Copy failed");
      } finally {
        g.ReleaseHdc(dest);
      }
      return image;
    } finally {
      Marshal.Release(target);
    }
  }

  static string Compare(Bitmap a, Bitmap b) {
    long absolute = 0;
    int pixels = 0, ink = 0;
    for(int y=0;y<a.Height;y++) for(int x=0;x<a.Width;x++) {
      var p = a.GetPixel(x,y);
      var q = b.GetPixel(x,y);
      if (p.ToArgb()!=-1 || q.ToArgb()!=-1) ink++;
      int d = Math.Abs(p.R-q.R)+Math.Abs(p.G-q.G)+Math.Abs(p.B-q.B);
      if (d!=0) pixels++;
      absolute += d;
    }
    if (ink==0) throw new Exception("No ink");
    return FormattableString.Invariant($"{pixels},{ink},{absolute/(3.0*ink):F3}");
  }

  static void Sheet(string family, string[] versions, int[] sizes, nint[] faces, string output, List<string> rows) {
    int max = sizes.Last();
    int w = max*56+8, h = max+12;
    const int label = 104;
    int block = h*versions.Length+14;
    using var image = new Bitmap(w+label+14,74+block*sizes.Length,PixelFormat.Format24bppRgb);
    using var g = Graphics.FromImage(image);
    using var title = new Font("Segoe UI",20,FontStyle.Bold,GraphicsUnit.Pixel);
    using var ui = new Font("Segoe UI",14,FontStyle.Regular,GraphicsUnit.Pixel);
    using var ink = new SolidBrush(Color.FromArgb(28,49,66));
    using var accent = new SolidBrush(Color.FromArgb(19,110,95));
    g.Clear(Color.White);
    g.DrawString($"Sarasa Rounded {family} SC  /  Regular    ·    DirectWrite  1:1",title,ink,16,8);
    g.DrawString("A   Unhinted        B   Adobe auto        C   Grouped        /        Natural measuring  ·  96 dpi",ui,accent,17,39);
    for (int i=0;i<sizes.Length;i++) {
      int top = 66+i*block, size=sizes[i];
      g.DrawLine(Pens.LightGray,16,top,image.Width-16,top);
      g.DrawString(size+" px",ui,ink,16,top+block/2-10);
      var strips = new List<Bitmap>();
      for(int v=0;v<versions.Length;v++) {
        int y=top+7+v*h;
        var strip=Render(faces[v],size,w,h);
        strips.Add(strip);
        g.DrawString(versions[v],ui,accent,76,y+h/2-10);
        g.DrawImageUnscaled(strip,label,y);
        for(int j=0;j<v;j++) rows.Add($"{family},{size},{versions[j]},{versions[v]},"+Compare(strips[j],strip));
      }
      foreach(var strip in strips) strip.Dispose();
    }
    image.Save(Path.Combine(output,$"{family}-{sizes.First()}-{max}px.png"),ImageFormat.Png);
  }

  static int Main(string[] args) {
    try {
      Run(args);
      return 0;
    } catch (Exception error) {
      Console.Error.WriteLine(error);
      return 1;
    }
  }

  static void Run(string[] args) {
    var root=Path.GetFullPath(args.Length>0?args[0]:"build/hint");
    var versions=args.Contains("--smoke")?new[]{"A"}:new[]{"A","B","C"};
    var output=Path.Combine(root,"preview",versions.Length==1?"smoke":"comparison");
    Directory.CreateDirectory(output);
    var rows = new List<string>{"family,px,left,right,changedPixels,unionInkPixels,meanAbsChannelDiffOnInk"};
    Check(DWriteCreateFactory(1,new Guid("b859ee5a-d838-4b5b-a2e8-1adc7d93db48"),out factory));
    nint rp, interop;
    Check(((delegate* unmanaged[Stdcall]<nint,nint*,int>)Slot(factory,10))(factory,&rp));
    Check(((delegate* unmanaged[Stdcall]<nint,nint*,int>)Slot(factory,17))(factory,&interop));
    parameters=rp;
    gdi=interop;
    try {
      foreach(var family in new[]{"Mono","Gothic"}) {
        var faces=versions.Select(v=>Open(Path.Combine(root,v,$"SarasaRounded{family}SC-Regular.otf"))).ToArray();
        try {
          Sheet(family,versions,new[]{10,11,12,13,14},faces,output,rows);
          Sheet(family,versions,new[]{16,18,20,24},faces,output,rows);
        } finally {
          foreach(nint face in faces) Marshal.Release(face);
        }
      }
      File.WriteAllLines(Path.Combine(output,"pixels.csv"),rows);
      if (versions.Length == 3)
        File.Copy(Path.Combine(AppContext.BaseDirectory, "index.html"), Path.Combine(output, "index.html"), true);
      Console.WriteLine(output);
    } finally {
      Marshal.Release(gdi);
      Marshal.Release(parameters);
      Marshal.Release(factory);
    }
  }
}
