-- CreateTable
CREATE TABLE "CountryGalleryImage" (
    "id" UUID NOT NULL,
    "countryId" UUID NOT NULL,
    "imageId" UUID NOT NULL,
    "captionEn" TEXT,
    "captionAr" TEXT,
    "credit" TEXT,
    "licence" TEXT,
    "sourceUrl" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CountryGalleryImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CountryGalleryImage_countryId_sortOrder_idx" ON "CountryGalleryImage"("countryId", "sortOrder");

-- AddForeignKey
ALTER TABLE "CountryGalleryImage" ADD CONSTRAINT "CountryGalleryImage_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "Country"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CountryGalleryImage" ADD CONSTRAINT "CountryGalleryImage_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "FileAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

