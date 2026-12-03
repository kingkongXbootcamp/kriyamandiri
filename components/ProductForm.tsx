"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Check,
  ImageOff,
  Layers,
  Plus,
  Trash2,
} from "lucide-react";
import {
  formatRupiahInput,
  parseRupiahToNumber,
  validateProductInput,
} from "@/lib/product-validators";
import {
  saveProduct,
  removeOrphanedUpload,
  ProductRecord,
} from "@/actions/product";
import ProductImageUploader from "@/components/ProductImageUploader";

interface ProductFormProps {
  userId: string;
  initialData?: ProductRecord | null;
}

interface VariantFormRow {
  localKey: string;
  id?: string;
  name: string;
  priceFormatted: string;
  weightGrams: string;
  stockQuantity: string;
}

const STEP_LABELS = [
  { num: 1 as const, label: "Foto" },
  { num: 2 as const, label: "Nama & Varian" },
  { num: 3 as const, label: "Stok & Simpan" },
];

export default function ProductForm({ userId, initialData }: ProductFormProps) {
  const router = useRouter();
  const isEditMode = Boolean(initialData?.id);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [imageUrl, setImageUrl] = useState<string>(
    initialData?.image_url || ""
  );
  const [name, setName] = useState<string>(initialData?.name || "");

  // State produk tunggal (ketika varian tidak dipakai)
  const [priceFormatted, setPriceFormatted] = useState<string>(
    initialData?.price ? formatRupiahInput(initialData.price) : ""
  );
  const [weightGrams, setWeightGrams] = useState<string>(
    initialData?.weight_grams ? String(initialData.weight_grams) : "250"
  );
  const [stockQuantity, setStockQuantity] = useState<string>(
    initialData?.stock_quantity !== undefined
      ? String(initialData.stock_quantity)
      : "10"
  );

  // State daftar varian produk
  const [variants, setVariants] = useState<VariantFormRow[]>(() => {
    if (initialData?.variants && initialData.variants.length > 0) {
      return initialData.variants.map((v, idx) => ({
        localKey: v.id || `init-${idx}`,
        id: v.id,
        name: v.name,
        priceFormatted: formatRupiahInput(v.price),
        weightGrams: String(v.weight_grams || 250),
        stockQuantity: String(v.stock_quantity ?? 0),
      }));
    }
    return [];
  });

  const [description, setDescription] = useState<string>(
    initialData?.description || ""
  );
  const [isAvailable, setIsAvailable] = useState<boolean>(
    initialData ? initialData.is_available : true
  );

  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>("");

  const hasVariants = variants.length > 0;

  // Ringkasan harga terendah & total stok dari daftar varian untuk pratinjau
  const variantSummary = useMemo(() => {
    if (!hasVariants) return null;
    const prices = variants.map((v) => parseRupiahToNumber(v.priceFormatted));
    const validPrices = prices.filter((p) => p > 0);
    const minPrice = validPrices.length > 0 ? Math.min(...validPrices) : 0;
    const totalStock = variants.reduce(
      (sum, v) => sum + Math.max(0, Math.floor(Number(v.stockQuantity) || 0)),
      0
    );
    return { minPrice, totalStock };
  }, [hasVariants, variants]);

  const handleAddVariantRow = () => {
    setError("");
    setVariants((prev) => {
      // Jika baru pertama kali menambah varian dan harga tunggal sudah diisi, jadikan varian pertama
      if (prev.length === 0 && parseRupiahToNumber(priceFormatted) > 0) {
        return [
          {
            localKey: `var-${Date.now()}-1`,
            name: "",
            priceFormatted,
            weightGrams: weightGrams || "250",
            stockQuantity: stockQuantity || "0",
          },
          {
            localKey: `var-${Date.now()}-2`,
            name: "",
            priceFormatted: "",
            weightGrams: "500",
            stockQuantity: "0",
          },
        ];
      }

      return [
        ...prev,
        {
          localKey: `var-${Date.now()}-${prev.length + 1}`,
          name: "",
          priceFormatted: "",
          weightGrams: "250",
          stockQuantity: "0",
        },
      ];
    });
  };

  const handleUpdateVariantRow = (
    localKey: string,
    field: keyof Omit<VariantFormRow, "localKey" | "id">,
    value: string
  ) => {
    setVariants((prev) =>
      prev.map((row) =>
        row.localKey === localKey ? { ...row, [field]: value } : row
      )
    );
  };

  const handleRemoveVariantRow = (localKey: string) => {
    setError("");
    setVariants((prev) => prev.filter((row) => row.localKey !== localKey));
  };

  const validateStep2 = (): boolean => {
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setError("Nama produk wajib diisi minimal 2 karakter.");
      return false;
    }

    if (hasVariants) {
      const seen = new Set<string>();
      for (let i = 0; i < variants.length; i++) {
        const v = variants[i];
        const vName = v.name.trim();
        if (!vName) {
          setError(`Nama varian ke-${i + 1} wajib diisi.`);
          return false;
        }
        if (seen.has(vName.toLowerCase())) {
          setError(`Nama varian "${vName}" tidak boleh sama.`);
          return false;
        }
        seen.add(vName.toLowerCase());

        const vPrice = parseRupiahToNumber(v.priceFormatted);
        if (vPrice < 100) {
          setError(`Harga varian "${vName}" minimal Rp 100.`);
          return false;
        }

        const vWeight = Math.round(Number(v.weightGrams) || 0);
        if (vWeight < 1) {
          setError(`Berat varian "${vName}" wajib diisi (minimal 1 gram).`);
          return false;
        }
      }
      return true;
    }

    const numericPrice = parseRupiahToNumber(priceFormatted);
    const check = validateProductInput({ name: cleanName, price: numericPrice });
    if (!check.isValid) {
      setError(check.error || "Periksa kembali nama dan harga produk.");
      return false;
    }

    const numericWeight = Math.round(Number(weightGrams) || 0);
    if (numericWeight < 1) {
      setError("Berat produk wajib diisi (minimal 1 gram).");
      return false;
    }

    return true;
  };

  const handleCancel = async () => {
    if (imageUrl && imageUrl !== initialData?.image_url) {
      await removeOrphanedUpload(imageUrl);
    }
    router.back();
  };

  const handleNextStep = () => {
    setError("");
    if (step === 1) {
      setStep(2);
      return;
    }

    if (step === 2) {
      if (!validateStep2()) return;
      setStep(3);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!validateStep2()) {
      setStep(2);
      return;
    }

    const variantPayload = hasVariants
      ? variants.map((v) => ({
          id: v.id,
          name: v.name.trim(),
          price: parseRupiahToNumber(v.priceFormatted),
          weight_grams: Math.max(1, Math.round(Number(v.weightGrams) || 250)),
          stock_quantity: Math.max(
            0,
            Math.floor(Number(v.stockQuantity) || 0)
          ),
          is_active: true,
        }))
      : [];

    const fallbackPrice = hasVariants
      ? Math.min(...variantPayload.map((v) => v.price))
      : parseRupiahToNumber(priceFormatted);

    const fallbackWeight = hasVariants
      ? variantPayload[0].weight_grams
      : Math.max(1, Math.round(Number(weightGrams) || 250));

    const fallbackStock = hasVariants
      ? variantPayload.reduce((sum, v) => sum + v.stock_quantity, 0)
      : Math.max(0, Math.floor(Number(stockQuantity) || 0));

    setSaving(true);
    try {
      await saveProduct(
        {
          name,
          price: fallbackPrice,
          weight_grams: fallbackWeight,
          stock_quantity: fallbackStock,
          description,
          image_url: imageUrl || null,
          is_available: isAvailable,
          variants: variantPayload,
        },
        initialData?.id
      );

      router.push("/dashboard/products");
      router.refresh();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Gagal menyimpan produk.";
      setError(message);
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Header & Indikator 3 Langkah */}
      <div className="border-b border-slate-200 bg-slate-50/80 p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <h1 className="text-base font-extrabold text-slate-900 sm:text-lg">
            {isEditMode ? "Edit Produk" : "Tambah Produk Baru"}
          </h1>
          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
            Langkah {step} / 3
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {STEP_LABELS.map((item) => {
            const isCompleted = item.num < step;
            const isCurrent = item.num === step;
            return (
              <button
                key={item.num}
                type="button"
                onClick={() => {
                  if (item.num < step || isEditMode) {
                    setError("");
                    setStep(item.num);
                  }
                }}
                aria-label={`Langkah ${item.num}: ${item.label}`}
                className="flex flex-col items-start gap-1.5 text-left"
              >
                <div
                  className={`h-1.5 w-full rounded-full transition-colors ${
                    item.num <= step ? "bg-emerald-600" : "bg-slate-200"
                  }`}
                />
                <span
                  className={`flex items-center gap-1 text-[11px] font-bold ${
                    isCurrent
                      ? "text-emerald-700"
                      : isCompleted
                      ? "text-slate-700"
                      : "text-slate-400"
                  }`}
                >
                  {isCompleted && <Check className="h-3 w-3 text-emerald-600" />}
                  <span>
                    {item.num}. {item.label}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mx-4 mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-medium text-rose-700 sm:mx-5"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="p-4 sm:p-5">
        {/* LANGKAH 1: FOTO PRODUK */}
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                1. Foto Produk
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Ambil foto langsung dari kamera HP atau pilih foto dari galeri.
              </p>
            </div>

            <ProductImageUploader
              userId={userId}
              currentImageUrl={imageUrl}
              savedImageUrl={initialData?.image_url}
              onUploaded={(url) => setImageUrl(url)}
              onUploadingChange={setUploadingImage}
            />

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                disabled={uploadingImage}
                onClick={handleCancel}
                className="min-h-[48px] w-1/3 rounded-xl bg-slate-100 px-4 text-sm font-bold text-slate-700 transition hover:bg-slate-200 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={uploadingImage}
                onClick={handleNextStep}
                className="min-h-[48px] w-2/3 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-50"
              >
                {imageUrl ? "Lanjut: Nama & Harga" : "Lewati Foto & Lanjut"}
              </button>
            </div>
          </div>
        )}

        {/* LANGKAH 2: NAMA, HARGA, & VARIAN PRODUK */}
        {step === 2 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                2. Nama, Harga & Varian Produk
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Isi nama produk, lalu atur harga tunggal atau tambahkan beberapa
                varian ukuran/kemasan.
              </p>
            </div>

            {/* Nama Produk Induk */}
            <div>
              <label
                htmlFor="product-name"
                className="mb-1.5 block text-xs font-bold text-slate-700"
              >
                Nama Produk <span className="text-rose-600">*</span>
              </label>
              <input
                id="product-name"
                type="text"
                maxLength={150}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Spaghetti Brulee Premium"
                className="h-12 w-full rounded-xl border border-slate-300 px-3.5 text-base text-slate-900 placeholder-slate-400 transition focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 sm:text-sm"
                autoFocus
              />
            </div>

            {/* Mode Harga Tunggal (Tampil jika belum ada varian) */}
            {!hasVariants && (
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5">
                <div>
                  <label
                    htmlFor="product-price"
                    className="mb-1.5 block text-xs font-bold text-slate-700"
                  >
                    Harga Satuan (Rupiah){" "}
                    <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative flex items-center">
                    <span className="pointer-events-none absolute left-3.5 text-sm font-extrabold text-slate-500">
                      Rp
                    </span>
                    <input
                      id="product-price"
                      type="text"
                      inputMode="numeric"
                      value={priceFormatted}
                      onChange={(e) =>
                        setPriceFormatted(formatRupiahInput(e.target.value))
                      }
                      placeholder="45.000"
                      className="h-11 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 text-base font-bold text-slate-900 placeholder-slate-400 transition focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 sm:text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="product-weight"
                      className="mb-1 block text-xs font-bold text-slate-700"
                    >
                      Berat (Gram) *
                    </label>
                    <input
                      id="product-weight"
                      type="number"
                      min={1}
                      max={500000}
                      value={weightGrams}
                      onChange={(e) => setWeightGrams(e.target.value)}
                      placeholder="500"
                      className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-900 outline-none focus:border-emerald-600"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="product-stock"
                      className="mb-1 block text-xs font-bold text-slate-700"
                    >
                      Stok Tersedia
                    </label>
                    <input
                      id="product-stock"
                      type="number"
                      min={0}
                      max={999999}
                      value={stockQuantity}
                      onChange={(e) => setStockQuantity(e.target.value)}
                      placeholder="10"
                      className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-900 outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Bagian Daftar Varian Produk */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Layers className="h-4 w-4 text-emerald-700" />
                  <span className="text-xs font-extrabold text-slate-800">
                    Varian Produk ({variants.length})
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleAddVariantRow}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-800 transition hover:bg-emerald-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Varian</span>
                </button>
              </div>

              {!hasVariants ? (
                <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-3 text-[11px] text-slate-500">
                  Punya beberapa ukuran atau rasa (contoh:{" "}
                  <strong>Brulee 500gr</strong> &{" "}
                  <strong>Brulee 1400gr</strong>)? Klik{" "}
                  <strong>+ Tambah Varian</strong> untuk mengatur harga, berat,
                  dan stok masing-masing.
                </p>
              ) : (
                <div className="space-y-3">
                  {variants.map((variant, index) => (
                    <div
                      key={variant.localKey}
                      className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/30 p-3.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-extrabold text-emerald-800">
                          Varian #{index + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleRemoveVariantRow(variant.localKey)
                          }
                          aria-label={`Hapus varian ${index + 1}`}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-rose-600 transition hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Hapus</span>
                        </button>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-slate-700">
                          Nama Varian *
                        </label>
                        <input
                          type="text"
                          maxLength={100}
                          value={variant.name}
                          onChange={(e) =>
                            handleUpdateVariantRow(
                              variant.localKey,
                              "name",
                              e.target.value
                            )
                          }
                          placeholder={
                            index === 0
                              ? "Contoh: Brulee 500gr"
                              : "Contoh: Brulee 1400gr"
                          }
                          className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 outline-none focus:border-emerald-600"
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-700">
                            Harga (Rp) *
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={variant.priceFormatted}
                            onChange={(e) =>
                              handleUpdateVariantRow(
                                variant.localKey,
                                "priceFormatted",
                                formatRupiahInput(e.target.value)
                              )
                            }
                            placeholder="45.000"
                            className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-extrabold text-slate-900 outline-none focus:border-emerald-600 sm:text-sm"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-700">
                            Berat (gr) *
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={500000}
                            value={variant.weightGrams}
                            onChange={(e) =>
                              handleUpdateVariantRow(
                                variant.localKey,
                                "weightGrams",
                                e.target.value
                              )
                            }
                            placeholder="500"
                            className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 sm:text-sm"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-700">
                            Stok
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={999999}
                            value={variant.stockQuantity}
                            onChange={(e) =>
                              handleUpdateVariantRow(
                                variant.localKey,
                                "stockQuantity",
                                e.target.value
                              )
                            }
                            placeholder="10"
                            className="h-10 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-900 outline-none focus:border-emerald-600 sm:text-sm"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setStep(1);
                }}
                className="min-h-[48px] w-1/3 rounded-xl bg-slate-100 px-4 text-sm font-bold text-slate-700 transition hover:bg-slate-200"
              >
                Kembali
              </button>
              <button
                type="button"
                onClick={handleNextStep}
                className="min-h-[48px] w-2/3 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.98]"
              >
                Lanjut: Deskripsi & Simpan
              </button>
            </div>
          </div>
        )}

        {/* LANGKAH 3: DESKRIPSI & STATUS STOK */}
        {step === 3 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                3. Deskripsi & Status Katalog
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Periksa ringkasan produk dan tentukan ketersediaan di katalog.
              </p>
            </div>

            {/* Kartu Pratinjau Produk */}
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center gap-3">
                {imageUrl ? (
                  <img
                    src={imageUrl}
                    alt={name}
                    className="h-14 w-14 shrink-0 rounded-xl border border-slate-200 bg-white object-cover"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl bg-slate-200 text-[10px] text-slate-500">
                    <ImageOff className="h-4 w-4" />
                    <span>No Foto</span>
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-slate-900">
                    {name}
                  </p>
                  <p className="mt-0.5 text-xs font-extrabold text-emerald-700">
                    {hasVariants && variantSummary
                      ? `Mulai Rp ${formatRupiahInput(variantSummary.minPrice)} (${variants.length} varian • Total stok ${variantSummary.totalStock})`
                      : `Rp ${priceFormatted || "0"} • ${weightGrams || 250}gr • Stok ${stockQuantity || 0}`}
                  </p>
                </div>
              </div>

              {hasVariants && (
                <div className="flex flex-wrap gap-1.5 border-t border-slate-200 pt-2">
                  {variants.map((v) => (
                    <span
                      key={v.localKey}
                      className="rounded-lg border border-emerald-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                    >
                      {v.name}:{" "}
                      <strong className="text-emerald-700">
                        Rp {v.priceFormatted}
                      </strong>{" "}
                      ({v.weightGrams}gr • stok {v.stockQuantity || 0})
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="product-desc"
                className="mb-1.5 block text-xs font-bold text-slate-700"
              >
                Deskripsi Singkat{" "}
                <span className="font-normal text-slate-400">(Opsional)</span>
              </label>
              <textarea
                id="product-desc"
                rows={3}
                maxLength={500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Contoh: Menu panggang creamy dengan topping keju melimpah."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base text-slate-900 placeholder-slate-400 transition focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 sm:text-sm"
              />
            </div>

            <div>
              <span className="mb-2 block text-xs font-bold text-slate-700">
                Status Ketersediaan
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsAvailable(true)}
                  className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold transition ${
                    isAvailable
                      ? "border-emerald-600 bg-emerald-50 text-emerald-800 shadow-xs"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                  <span>Tersedia (Ada)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsAvailable(false)}
                  className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold transition ${
                    !isAvailable
                      ? "border-rose-600 bg-rose-50 text-rose-800 shadow-xs"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                  <span>Stok Habis</span>
                </button>
              </div>
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setError("");
                  setStep(2);
                }}
                className="min-h-[48px] w-1/3 rounded-xl bg-slate-100 px-4 text-sm font-bold text-slate-700 transition hover:bg-slate-200 disabled:opacity-50"
              >
                Kembali
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[48px] w-2/3 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-50"
              >
                {saving
                  ? "Menyimpan..."
                  : isEditMode
                  ? "Simpan Perubahan"
                  : "Simpan & Publikasikan"}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}