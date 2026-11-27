using System.Buffers.Binary;

namespace Azunt.Signature;

/// <summary>Validation of the bounded PNG data URL returned by the signature dialog.
/// This checks encoding and dimensions, not the complete PNG contents or legal identity.</summary>
public static class SignatureImage
{
    public const int MaxDataUrlLength = 20000;
    public static bool IsValid(string? dataUrl)
    {
        const string prefix = "data:image/png;base64,";
        if (dataUrl is null || dataUrl.Length > MaxDataUrlLength || !dataUrl.StartsWith(prefix, StringComparison.Ordinal)) return false;
        try
        {
            var bytes = Convert.FromBase64String(dataUrl[prefix.Length..]);
            if (!string.Equals(Convert.ToBase64String(bytes), dataUrl[prefix.Length..], StringComparison.Ordinal)
                || bytes.Length <= 24 || !bytes.AsSpan().StartsWith(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 })
                || !bytes.AsSpan(12, 4).SequenceEqual(new byte[] { 73, 72, 68, 82 })) return false;
            var width = BinaryPrimitives.ReadUInt32BigEndian(bytes.AsSpan(16, 4));
            var height = BinaryPrimitives.ReadUInt32BigEndian(bytes.AsSpan(20, 4));
            return (width == 500 && height == 130) || (width == 250 && height == 65);
        }
        catch (FormatException) { return false; }
    }
}
