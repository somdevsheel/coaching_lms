-- CreateEnum
CREATE TYPE "RecordingStatus" AS ENUM ('RECORDING', 'PROCESSING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "class_recordings" (
    "id" UUID NOT NULL,
    "class_session_id" UUID NOT NULL,
    "egress_id" VARCHAR(100) NOT NULL,
    "status" "RecordingStatus" NOT NULL DEFAULT 'RECORDING',
    "storage_key" VARCHAR(400) NOT NULL,
    "media_asset_id" UUID,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMP(3),
    "duration_sec" INTEGER,
    "error" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "class_recordings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "class_recordings_egress_id_key" ON "class_recordings"("egress_id");

-- CreateIndex
CREATE UNIQUE INDEX "class_recordings_storage_key_key" ON "class_recordings"("storage_key");

-- CreateIndex
CREATE UNIQUE INDEX "class_recordings_media_asset_id_key" ON "class_recordings"("media_asset_id");

-- CreateIndex
CREATE INDEX "class_recordings_class_session_id_idx" ON "class_recordings"("class_session_id");

-- CreateIndex
CREATE INDEX "class_recordings_status_idx" ON "class_recordings"("status");

-- AddForeignKey
ALTER TABLE "class_recordings" ADD CONSTRAINT "class_recordings_class_session_id_fkey" FOREIGN KEY ("class_session_id") REFERENCES "class_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_recordings" ADD CONSTRAINT "class_recordings_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

