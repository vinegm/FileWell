export interface FileConversion {
  status: "idle" | "converting" | "done" | "error";
  selectedType: string;
  downloadUrl?: string;
  error?: string;
}

export interface FileItem {
  id: number;
  file: File;
  conversion: FileConversion;
}
