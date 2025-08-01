# Google Takeout Media Fixer

> **Note**: This script was generated with AI assistance but has been thoroughly tested on personal Google Takeout files to ensure it works correctly and safely processes media files without data loss.

A comprehensive Node.js tool that **directly modifies your media files** to fix common issues with Google Takeout media exports:

1. **Fix misnamed files**: Corrects files with wrong extensions (e.g., `.ARW` files that are actually JPEG, `.png` files that are actually JPEG)
2. **Restore metadata**: Reads Google's supplemental JSON files and updates timestamps for photos, videos, and RAW files
3. **Support multiple formats**: Handles images (JPEG, PNG, GIF, TIFF, HEIC), RAW files (ARW, CR2, NEF, DNG), and videos (MP4, MOV, AVI, MKV, WEBM)

## The Problem

Google Takeout often exports media with issues:
- Incorrect file extensions (`.ARW` instead of `.jpg`, `.png` instead of `.jpg`)
- Stripped metadata (missing creation dates)
- However, it provides supplemental JSON files containing the original metadata

## Installation

```bash
npm install
```

> ⚠️ **IMPORTANT**: This tool directly modifies your media files (renames and updates metadata). Always backup your Google Takeout files before running this tool. Test on a small subset first.

## Usage

### Process single directory
```bash
node index.js /path/to/your/takeout/photos
```

### Process multiple directories
```bash
node index.js "/path/to/photos/2022" "/path/to/photos/2023" "/path/to/photos/2024"
```

When processing multiple directories, the tool will:
- Validate all provided paths before starting
- Show a summary of valid and invalid directories
- Ask for confirmation before proceeding
- Process each valid directory sequentially
- Create separate log files in each directory
- Provide progress updates between directories
- Show a final summary of all processed directories

## What it does

1. **Finds all media files** in the specified directory (recursively)
2. **Detects actual file types** using file headers and exiftool
3. **Renames files to correct extensions** (e.g., `.ARW` → `.jpg`, misnamed `.png` → `.jpg`)
4. **Reads companion metadata JSON files** with flexible naming patterns:
   - Standard: `.supplemental-metadata.json`
   - Shortened: `.suppl.json`
   - Numbered: `file(1).ext` → `file.ext.supplemental-metadata(1).json`
5. **Updates metadata with correct timestamps** (preserves existing metadata)
6. **Fallback timestamp updates**: For protected files that can't have metadata modified, updates file system timestamps instead
7. **Handles multiple file types**:
   - **Images**: JPEG, PNG, GIF, TIFF, HEIC
   - **RAW files**: ARW, CR2, NEF, DNG
   - **Videos**: MP4, MOV, AVI, MKV, WEBM
8. **Provides detailed logging** of all operations

## Features

- **Multiple directory support**: Process multiple directories in one command with validation and confirmation
- **Safe operation**: Won't overwrite existing files
- **Preserves existing metadata**: Only adds missing timestamp data
- **Smart file type detection**: Handles misnamed files with wrong extensions
- **Flexible JSON matching**: Supports various Google Takeout JSON naming patterns
- **Fallback timestamp updates**: Updates file system dates when metadata is protected
- **Comprehensive file support**: Images, RAW files, and videos
- **Detailed logging**: Shows exactly what was processed with file types
- **Error handling**: Continues processing even if individual files fail
- **Cross-platform**: Works on macOS, Linux, and Windows

## Requirements

- Node.js 14+
- The tool uses `exiftool-vendored` which includes a bundled exiftool binary

## Multiple Directory Processing

When you provide multiple directory paths, the tool follows this workflow:

1. **Path Validation**: Checks each provided path to ensure it exists and is a directory
2. **Summary Display**: Shows how many directories are valid vs invalid
3. **User Confirmation**: Asks if you want to proceed with processing the valid directories
4. **Sequential Processing**: Processes each directory one by one, maintaining separate contexts
5. **Individual Logs**: Creates a separate log file in each processed directory
6. **Progress Updates**: Shows clear progress between directories
7. **Final Summary**: Displays total directories processed successfully

### Example Multiple Directory Output

```
=== Google Takeout Photo Fixer - Multiple Directory Mode ===
Received 3 directory path(s):
  1. /mnt/photos/2022
  2. /mnt/photos/2023
  3. /mnt/photos/invalid

Validating directories...

Validation Results:
  Valid directories: 2
  Invalid directories: 1

Valid directories:
  1. /mnt/photos/2022
  2. /mnt/photos/2023

Invalid directories:
  1. /mnt/photos/invalid (does not exist)

Ready to process 2 valid directories.
Do you want to continue? (y/N): y

Starting processing...

================================================================================
Processing directory 1/2: /mnt/photos/2022
================================================================================
[Processing output for first directory...]

Completed directory 1/2. Moving to next directory...

================================================================================
Processing directory 2/2: /mnt/photos/2023
================================================================================
[Processing output for second directory...]

================================================================================
ALL DIRECTORIES PROCESSED
Successfully processed 2 directories
================================================================================
```

## How it handles different scenarios

### Standard Processing
- **Misnamed files**: Detects actual file type and renames to correct extension
- **Missing metadata**: Updates internal EXIF/metadata with timestamps from JSON files
- **Existing metadata**: Preserves files that already have correct timestamps

### Protected Files Fallback
Some video files (especially MP4s with certain internal structures) cannot have their metadata modified due to technical limitations. For these files, the tool:
- **Detects the limitation**: Recognizes when exiftool cannot write metadata
- **Falls back gracefully**: Updates file system timestamps instead
- **Preserves timing**: File browsers and photo apps will show correct dates
- **Logs clearly**: Shows "TIMESTAMPS UPDATED" vs "METADATA UPDATED" in logs

### JSON File Matching
The tool handles various Google Takeout JSON naming patterns:
- **Standard**: `photo.jpg.supplemental-metadata.json`
- **Shortened**: `photo.jpg.suppl.json`
- **Numbered duplicates**: `photo(1).jpg` → `photo.jpg.supplemental-metadata(1).json`

## Safety and Best Practices

### Before You Start
1. **Test on a small subset** of files first (copy 10-20 files to a test directory)
2. **Ensure sufficient disk space** - the tool may create renamed files
3. **Close photo management apps** that might be accessing the files
4. **Run from a local drive** rather than network storage for better performance

### What the Tool Does NOT Do
- Does not delete original files (only renames them)
- Does not modify files that already have correct metadata
- Does not process files without corresponding JSON metadata
- Does not upload or transmit any data externally
- Does not modify the original JSON metadata files

### Troubleshooting
- **Permission errors**: Ensure you have write access to the directory
- **Out of space**: Check available disk space before processing large libraries
- **Slow performance**: Process smaller batches or run on local storage
- **Missing dependencies**: Run `npm install` to ensure all packages are installed
- **Exiftool errors**: The tool includes fallback methods for problematic files

### Recovery
If something goes wrong:
1. Stop the process (Ctrl+C)
2. Check the generated log file for details
3. Restore from your backup if needed
4. Report issues with log file details

## Example Output

```
[2025-07-29T06:30:00.000Z] Starting Google Takeout media fixer...
[2025-07-29T06:30:00.000Z] Working directory: /path/to/your/photos
[2025-07-29T06:30:00.000Z] Found 6 media files
[2025-07-29T06:30:00.000Z] Processing: DSC03092.ARW
[2025-07-29T06:30:00.000Z] Found metadata JSON: DSC03092.ARW.supplemental-metadata.json
[2025-07-29T06:30:00.000Z] Renamed: DSC03092.ARW → DSC03092.jpg (JPEG file)
[2025-07-29T06:30:01.000Z] Updated metadata for DSC03092.jpg (JPEG): 2023:05:07 21:39:10 UTC
[2025-07-29T06:30:01.000Z] Processing: IMG_1234.png
[2025-07-29T06:30:01.000Z] Found metadata JSON: IMG_1234.png.suppl.json
[2025-07-29T06:30:01.000Z] Renamed: IMG_1234.png → IMG_1234.jpg (JPEG file)
[2025-07-29T06:30:02.000Z] Updated metadata for IMG_1234.jpg (JPEG): 2023:05:07 21:39:14 UTC
[2025-07-29T06:30:02.000Z] Processing: DSC00121.ARW
[2025-07-29T06:30:03.000Z] Found metadata JSON: DSC00121.ARW.supplemental-metadata.json
[2025-07-29T06:30:03.000Z] Updated metadata for DSC00121.ARW (ARW): 2023:05:07 21:39:20 UTC
[2025-07-29T06:30:03.000Z] Processing: video.mp4
[2025-07-29T06:30:04.000Z] Found metadata JSON: video.mp4.supplemental-metadata.json
[2025-07-29T06:30:04.000Z] Updated metadata for video.mp4 (MP4): 2023:05:07 21:39:25 UTC
[2025-07-29T06:30:04.000Z] Processing: protected_video.mp4
[2025-07-29T06:30:05.000Z] Found metadata JSON: protected_video.mp4.supplemental-metadata.json
[2025-07-29T06:30:05.000Z] File protected_video.mp4 has protected structure, updating file timestamps instead
[2025-07-29T06:30:05.000Z] Updated file timestamps for protected_video.mp4 (MP4): 2023-05-07T21:39:30.000Z
[2025-07-29T06:30:05.000Z] Processing: existing_photo.jpg
[2025-07-29T06:30:06.000Z] Metadata date already exists for existing_photo.jpg (JPEG), skipping
==================================================
PROCESSING COMPLETE
Files processed: 6
Files renamed: 2
Metadata updated: 4
==================================================
```

## License

This project is licensed under the MIT License - see the LICENSE file for details.

## Contributing

Contributions are welcome! Please:
1. Test thoroughly on your own files first
2. Include detailed descriptions of changes
3. Add appropriate error handling
4. Update documentation as needed

## Support

This is a community tool. For issues:
1. Check the troubleshooting section above
2. Review the generated log files
3. Test with a small subset of files
4. Create detailed issue reports with log excerpts (remove personal paths)

## Acknowledgments

- Built with [exiftool-vendored](https://github.com/photostructure/exiftool-vendored.js) for metadata handling
- Uses [glob](https://github.com/isaacs/node-glob) for file pattern matching
- Created to solve common Google Takeout media export issues

---

## Disclaimer

This software is provided "as is" without warranty. Use at your own risk and always backup your files first. Not affiliated with Google LLC.