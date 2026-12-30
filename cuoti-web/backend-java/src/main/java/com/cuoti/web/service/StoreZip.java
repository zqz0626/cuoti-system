package com.cuoti.web.service;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.List;
import java.util.zip.CRC32;

/**
 * STORED（不压缩）ZIP 写入器。与 Node lib/zip.js 的 createZip 逐字节同构：
 * UTF-8 文件名（flag 0x0800）、无额外字段、无数据描述符、central directory 偏移正确。
 * 这样 Java 生成的数据导出包可以被 Node 的 readZip / previewImportPackage / importExportPackage 直接读取。
 */
public final class StoreZip {

    public record Entry(String name, byte[] data) {
    }

    private StoreZip() {
    }

    public static byte[] create(List<Entry> entries) {
        LocalDateTime now = LocalDateTime.now();
        int year = Math.max(1980, now.getYear());
        int time = (now.getHour() << 11) | (now.getMinute() << 5) | (now.getSecond() / 2);
        int date = ((year - 1980) << 9) | (now.getMonthValue() << 5) | now.getDayOfMonth();

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ByteArrayOutputStream central = new ByteArrayOutputStream();
        long offset = 0;
        for (Entry entry : entries) {
            byte[] name = entry.name().replace('\\', '/').getBytes(StandardCharsets.UTF_8);
            byte[] data = entry.data() == null ? new byte[0] : entry.data();
            CRC32 crc32 = new CRC32();
            crc32.update(data);
            long crc = crc32.getValue();

            byte[] local = new byte[30];
            putInt(local, 0, 0x04034b50);
            putShort(local, 4, 20);
            putShort(local, 6, 0x0800);
            putShort(local, 8, 0);
            putShort(local, 10, time);
            putShort(local, 12, date);
            putInt(local, 14, crc);
            putInt(local, 18, data.length);
            putInt(local, 22, data.length);
            putShort(local, 26, name.length);
            putShort(local, 28, 0);
            out.write(local, 0, local.length);
            out.write(name, 0, name.length);
            out.write(data, 0, data.length);

            byte[] directory = new byte[46];
            putInt(directory, 0, 0x02014b50);
            putShort(directory, 4, 20);
            putShort(directory, 6, 20);
            putShort(directory, 8, 0x0800);
            putShort(directory, 10, 0);
            putShort(directory, 12, time);
            putShort(directory, 14, date);
            putInt(directory, 16, crc);
            putInt(directory, 20, data.length);
            putInt(directory, 24, data.length);
            putShort(directory, 28, name.length);
            putShort(directory, 30, 0);
            putShort(directory, 32, 0);
            putShort(directory, 34, 0);
            putShort(directory, 36, 0);
            putInt(directory, 38, 0);
            putInt(directory, 42, offset);
            central.write(directory, 0, directory.length);
            central.write(name, 0, name.length);
            offset += 30L + name.length + data.length;
        }
        byte[] centralBytes = central.toByteArray();
        out.write(centralBytes, 0, centralBytes.length);
        byte[] end = new byte[22];
        putInt(end, 0, 0x06054b50);
        putShort(end, 4, 0);
        putShort(end, 6, 0);
        putShort(end, 8, entries.size());
        putShort(end, 10, entries.size());
        putInt(end, 12, centralBytes.length);
        putInt(end, 16, offset);
        putShort(end, 20, 0);
        out.write(end, 0, end.length);
        return out.toByteArray();
    }

    private static void putShort(byte[] buffer, int offset, int value) {
        buffer[offset] = (byte) (value & 0xff);
        buffer[offset + 1] = (byte) ((value >>> 8) & 0xff);
    }

    private static void putInt(byte[] buffer, int offset, long value) {
        buffer[offset] = (byte) (value & 0xff);
        buffer[offset + 1] = (byte) ((value >>> 8) & 0xff);
        buffer[offset + 2] = (byte) ((value >>> 16) & 0xff);
        buffer[offset + 3] = (byte) ((value >>> 24) & 0xff);
    }
}
