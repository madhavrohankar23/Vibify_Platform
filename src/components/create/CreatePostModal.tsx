import { useState, useRef } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ArrowLeft, ImageIcon, MapPin } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useProfile } from "@/hooks/useProfile";
import { api } from "@/lib/api";
import { toast } from "sonner";

interface CreatePostModalProps {
  open: boolean;
  onClose: () => void;
}

const CreatePostModal = ({ open, onClose }: CreatePostModalProps) => {
  const [step, setStep] = useState<"select" | "edit">("select");
  const [preview, setPreview] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [location, setLocation] = useState("");
  const [category, setCategory] = useState('general');
  const [file, setFile] = useState<File | null>(null);
  const [sharing, setSharing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { user } = useAuth();
  const { profile } = useProfile();

  const avatarUrl = profile?.avatar_url || `https://ui-avatars.com/api/?name=${profile?.username || 'U'}&background=random&size=48`;

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) {
      setFile(f);
      const reader = new FileReader();
      reader.onload = (ev) => {
        setPreview(ev.target?.result as string);
        setStep("edit");
      };
      reader.readAsDataURL(f);
    }
  };

  const handleShare = async () => {
    if (!user || !file) return;
    setSharing(true);
    try {
      const ext = file.name.split(".").pop();
      const path = `${user.id}/${Date.now()}.${ext}`;
      const { error: uploadError } = await api.storage.from("posts").upload(path, file);
      if (uploadError) throw uploadError;
      const { data: urlData } = api.storage.from("posts").getPublicUrl(path);
      const { error: insertError } = await api.from("posts").insert({
        user_id: user.id,
        image_url: urlData.publicUrl,
        caption,
        location,
        category,
      });
      if (insertError) throw insertError;
      toast.success("Post shared!");
      handleClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to share post");
    } finally {
      setSharing(false);
    }
  };

  const handleClose = () => {
    setStep("select");
    setPreview(null);
    setCaption("");
    setLocation("");
    setCategory('general');
    setFile(null);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-lg p-0 gap-0 overflow-hidden rounded-2xl border-white/10" style={{ background: 'rgba(26, 26, 29, 0.95)', backdropFilter: 'blur(32px)' }}>
        <DialogTitle className="sr-only">Create new post</DialogTitle>
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/5">
          {step === "edit" ? (
            <button onClick={() => setStep("select")}><ArrowLeft className="w-5 h-5" /></button>
          ) : <div />}
          <span className="font-semibold text-sm">Create new post</span>
          {step === "edit" ? (
            <button onClick={handleShare} disabled={sharing} className="text-primary font-semibold text-sm hover:opacity-80 transition-opacity">
              {sharing ? "Sharing..." : "Share"}
            </button>
          ) : <div />}
        </div>

        {step === "select" ? (
          <div className="flex flex-col items-center justify-center py-16 gap-4">
            <ImageIcon className="w-20 h-20 text-muted-foreground" strokeWidth={1} />
            <p className="text-xl">Drag photos and videos here</p>
            <button onClick={() => fileRef.current?.click()} className="btn-primary-glass text-primary-foreground px-6 py-2.5 rounded-xl text-sm font-semibold">
              Select from computer
            </button>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row">
            <div className="sm:w-1/2 aspect-square bg-secondary/20">
              {preview && <img src={preview} alt="Preview" className="w-full h-full object-cover" />}
            </div>
            <div className="sm:w-1/2 p-4 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <img src={avatarUrl} alt="" className="w-7 h-7 rounded-full object-cover ring-1 ring-white/10" />
                <span className="text-sm font-semibold">{profile?.username}</span>
              </div>
              <textarea
                placeholder="Write a caption..."
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                className="flex-1 resize-none text-sm bg-transparent outline-none min-h-[120px] placeholder:text-muted-foreground"
                maxLength={2200}
              />
              <span className="text-xs text-muted-foreground text-right">{caption.length}/2,200</span>
              <label className="text-xs text-muted-foreground">Category<select aria-label="Post category" value={category} onChange={e => setCategory(e.target.value)} className="w-full bg-card border rounded-lg mt-1 p-2 text-sm text-foreground">{['general', 'technology', 'art', 'education', 'music', 'food', 'travel', 'fitness', 'gaming'].map(c => <option key={c} value={c}>{c}</option>)}</select></label>
              <div className="flex items-center justify-between border-t border-white/5 pt-3">
                <input placeholder="Add location" value={location} onChange={(e) => setLocation(e.target.value)} className="text-sm bg-transparent outline-none flex-1 placeholder:text-muted-foreground" />
                <MapPin className="w-4 h-4 text-muted-foreground" />
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default CreatePostModal;
