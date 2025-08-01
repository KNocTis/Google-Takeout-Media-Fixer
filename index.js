#!/usr/bin/env node

const fs = require('fs').promises;
const path = require('path');
const { glob } = require('glob');
const { exiftool } = require('exiftool-vendored');

class GoogleTakeoutFixer {
  constructor() {
    this.stats = {
      processed: 0,
      renamed: 0,
      exifUpdated: 0
    };
    this.errors = [];
    this.logEntries = [];
    this.logFilePath = null;
    this.jsonMetadataMap = new Map();
  }

  log(message) {
    console.log(`[${new Date().toISOString()}] ${message}`);
  }

  logToFile(entry) {
    this.logEntries.push(entry);
  }

  logError(message, error = null) {
    const errorMsg = error ? `${message}: ${error.message}` : message;
    console.error(`[ERROR] ${errorMsg}`);
    this.errors.push(errorMsg);
  }

  async findMediaFiles(directory = '.') {
    try {
      const extensions = ['ARW', 'arw', 'JPG', 'jpg', 'JPEG', 'jpeg', 'PNG', 'png', 'GIF', 'gif',
        'MP4', 'mp4', 'MOV', 'mov', 'AVI', 'avi', 'MKV', 'mkv', 'WEBM', 'webm',
        'HEIC', 'heic', 'TIFF', 'tiff', 'TIF', 'tif', 'CR2', 'cr2', 'NEF', 'nef', 'DNG', 'dng'];
      const pattern = path.join(directory, `**/*.{${extensions.join(',')}}`);
      const files = await glob(pattern, { nodir: true });
      this.log(`Found ${files.length} media files`);

      await this.loadAllJsonMetadata(directory);
      return files;
    } catch (error) {
      this.logError('Error finding media files', error);
      return [];
    }
  }

  async loadAllJsonMetadata(directory = '.') {
    try {
      const jsonPattern = path.join(directory, '**/*.json');
      const jsonFiles = await glob(jsonPattern, { nodir: true });
      this.log(`Found ${jsonFiles.length} JSON files, creating metadata mapping...`);

      // Just store the JSON file paths, don't read content yet
      this.createMediaToJsonMapping(jsonFiles);
      this.log(`Created metadata mapping for ${this.jsonMetadataMap.size} media files`);
    } catch (error) {
      this.logError('Error loading JSON metadata', error);
    }
  }

  createMediaToJsonMapping(jsonFiles) {
    for (const jsonPath of jsonFiles) {
      const jsonDir = path.dirname(jsonPath);
      const jsonBasename = path.basename(jsonPath);

      const mediaFilenames = this.extractMediaFilenameFromJson(jsonBasename);
      const filenames = Array.isArray(mediaFilenames) ? mediaFilenames : [mediaFilenames];

      for (const mediaFilename of filenames) {
        if (mediaFilename) {
          const potentialMediaPath = path.join(jsonDir, mediaFilename);
          if (!this.jsonMetadataMap.has(potentialMediaPath)) {
            this.jsonMetadataMap.set(potentialMediaPath, {
              jsonPath,
              jsonBasename
            });
          }
        }
      }
    }
  }

  extractMediaFilenameFromJson(jsonBasename) {
    const withoutJson = jsonBasename.replace(/\.json$/, '');

    const patterns = [
      // Pattern 1: Handle double-dot JSON files - filename..json becomes filename.
      {
        regex: /^(.+)\.$/, 
        handler: (match) => match[1]
      },
      // Pattern 2: Numbered files with extension - DSC00099.ARW.supplemental-metadata(1)
      {
        regex: /^(.+)\.([A-Za-z0-9]+)\.supplemental-.*\((\d+)\)$/,
        handler: (match) => {
          const [, baseName, extension, number] = match;
          const extensions = ['ARW', 'arw', 'JPG', 'jpg', 'JPEG', 'jpeg', 'PNG', 'png', 'GIF', 'gif', 'MP4', 'mp4', 'MOV', 'mov'];
          return [`${baseName}(${number}).${extension}`, ...extensions.filter(ext => ext !== extension).map(ext => `${baseName}(${number}).${ext}`)];
        }
      },
      // Pattern 3: Extension without number - DSC00121.ARW.supplemental-metadata
      {
        regex: /^(.+)\.([A-Za-z0-9]+)\.supplemental-.*$/,
        handler: (match) => `${match[1]}.${match[2]}`
      },
      // Pattern 4: Direct match - filename.supplemental-metadata
      {
        regex: /^(.+)\.supplemental-metadata$/,
        handler: (match) => match[1]
      },
      // Pattern 5: Partial supplemental - filename.supplemental-{anything}
      {
        regex: /^(.+)\.supplemental-.*/,
        handler: (match) => match[1]
      },
      // Pattern 6: Short patterns - filename.supp, filename.s, etc.
      {
        regex: /^(.+)\.(supp|sup|s|meta|met|m)$/,
        handler: (match) => match[1]
      },
      // Pattern 7: Any middle part - filename.{anything}
      {
        regex: /^(.+)\..+$/,
        handler: (match) => match[1]
      }
    ];

    for (const pattern of patterns) {
      const match = withoutJson.match(pattern.regex);
      if (match) return pattern.handler(match);
    }

    return null;
  }

  async getFileTypeInfo(filePath) {
    const extension = path.extname(filePath).toLowerCase().substring(1);

    const supportedTypes = {
      'JPEG': { category: 'image', correctExtensions: ['jpg', 'jpeg'] },
      'PNG': { category: 'image', correctExtensions: ['png'] },
      'GIF': { category: 'image', correctExtensions: ['gif'] },
      'TIFF': { category: 'image', correctExtensions: ['tiff', 'tif'] },
      'HEIC': { category: 'image', correctExtensions: ['heic'] },
      'ARW': { category: 'raw', correctExtensions: ['arw'] },
      'CR2': { category: 'raw', correctExtensions: ['cr2'] },
      'NEF': { category: 'raw', correctExtensions: ['nef'] },
      'DNG': { category: 'raw', correctExtensions: ['dng'] },
      'MP4': { category: 'video', correctExtensions: ['mp4'] },
      'MOV': { category: 'video', correctExtensions: ['mov'] },
      'AVI': { category: 'video', correctExtensions: ['avi'] },
      'MKV': { category: 'video', correctExtensions: ['mkv'] },
      'WEBM': { category: 'video', correctExtensions: ['webm'] }
    };

    try {
      const metadata = await exiftool.read(filePath);
      const actualType = metadata.FileType;

      if (supportedTypes[actualType]) {
        const typeInfo = supportedTypes[actualType];
        return {
          actualType,
          category: typeInfo.category,
          currentExtension: extension,
          correctExtensions: typeInfo.correctExtensions,
          needsRename: !typeInfo.correctExtensions.includes(extension),
          isSupported: true
        };
      }

      return { isSupported: false, actualType, currentExtension: extension };
    } catch (error) {
      return await this.detectFileTypeFromHeader(filePath, extension);
    }
  }

  async detectFileTypeFromHeader(filePath, extension) {
    try {
      const buffer = await fs.readFile(filePath, { start: 0, end: 12 });

      const headerSignatures = [
        { signature: [0xFF, 0xD8, 0xFF], type: 'JPEG', extensions: ['jpg', 'jpeg'] },
        { signature: [0x89, 0x50, 0x4E, 0x47], type: 'PNG', extensions: ['png'] },
        { signature: [0x47, 0x49, 0x46, 0x38], type: 'GIF', extensions: ['gif'] }
      ];

      for (const { signature, type, extensions } of headerSignatures) {
        if (signature.every((byte, i) => buffer[i] === byte)) {
          return {
            actualType: type,
            category: 'image',
            currentExtension: extension,
            correctExtensions: extensions,
            needsRename: !extensions.includes(extension),
            isSupported: true
          };
        }
      }

      return { isSupported: false, actualType: 'Unknown', currentExtension: extension };
    } catch (readError) {
      this.logError(`Cannot determine file type for ${filePath}`, readError);
      return { isSupported: false, actualType: 'Unknown', currentExtension: 'unknown' };
    }
  }

  async renameToCorrectExtension(filePath, typeInfo) {
    if (!typeInfo.needsRename) return filePath;

    const correctExtension = typeInfo.correctExtensions[0];
    const currentExtension = path.extname(filePath);
    const basePath = filePath.replace(new RegExp(`\\${currentExtension}$`, 'i'), '');
    const newPath = `${basePath}.${correctExtension}`;
    const finalPath = await this.findAvailableFilename(newPath);

    if (finalPath === filePath) return filePath;

    try {
      await fs.rename(filePath, finalPath);
      const renameMsg = `${path.basename(filePath)} → ${path.basename(finalPath)} (${typeInfo.actualType} file)`;
      this.log(`Renamed: ${renameMsg}`);
      this.logToFile(`RENAMED: ${renameMsg}`);
      this.stats.renamed++;

      await this.renameCorrespondingJsonFiles(filePath, finalPath);
      return finalPath;
    } catch (error) {
      this.logError(`Failed to rename ${filePath}`, error);
      return filePath;
    }
  }

  async findAvailableFilename(targetPath) {
    try {
      await fs.access(targetPath);
      const ext = path.extname(targetPath);
      const basePath = targetPath.replace(new RegExp(`\\${ext}$`), '');

      for (let counter = 1; counter < 1000; counter++) {
        const numberedPath = `${basePath}(${counter})${ext}`;
        try {
          await fs.access(numberedPath);
        } catch {
          return numberedPath;
        }
      }

      this.logError(`Could not find available filename after 1000 attempts for ${targetPath}`);
      return targetPath;
    } catch {
      return targetPath;
    }
  }

  async renameCorrespondingJsonFiles(originalFilePath, newFilePath) {
    const jsonInfo = this.jsonMetadataMap.get(originalFilePath);
    if (!jsonInfo) return;

    try {
      const originalJsonPath = jsonInfo.jsonPath;
      const originalJsonBasename = path.basename(originalJsonPath);
      const originalMediaBasename = path.basename(originalFilePath);
      const newMediaBasename = path.basename(newFilePath);

      const newJsonBasename = originalJsonBasename.replace(originalMediaBasename, newMediaBasename);
      const newJsonPath = path.join(path.dirname(newFilePath), newJsonBasename);
      const finalJsonPath = await this.findAvailableFilename(newJsonPath);

      await fs.rename(originalJsonPath, finalJsonPath);
      const jsonRenameMsg = `${originalJsonBasename} → ${path.basename(finalJsonPath)} (metadata)`;
      this.log(`Renamed JSON: ${jsonRenameMsg}`);
      this.logToFile(`RENAMED JSON: ${jsonRenameMsg}`);

      // Update the mapping with the new paths
      this.jsonMetadataMap.delete(originalFilePath);
      this.jsonMetadataMap.set(newFilePath, {
        jsonPath: finalJsonPath,
        jsonBasename: path.basename(finalJsonPath)
      });
    } catch (error) {
      this.logError(`Failed to rename JSON file for ${path.basename(originalFilePath)}`, error);
    }
  }

  async readMetadataJson(filePath) {
    const fileName = path.basename(filePath);
    const jsonInfo = this.jsonMetadataMap.get(filePath);

    if (jsonInfo) {
      this.log(`Found metadata JSON: ${jsonInfo.jsonBasename} for ${fileName}`);

      // Now read and parse the JSON file content (lazy loading)
      try {
        const content = await fs.readFile(jsonInfo.jsonPath, 'utf8');
        const metadata = JSON.parse(content);

        if (metadata.photoTakenTime?.timestamp) {
          return metadata;
        } else {
          this.log(`JSON file ${jsonInfo.jsonBasename} has no valid timestamp`);
          return null;
        }
      } catch (error) {
        this.logError(`Failed to read JSON file ${jsonInfo.jsonBasename}`, error);
        return null;
      }
    }

    this.log(`No metadata JSON found for ${fileName}`);
    return null;
  }

  async updateMetadata(filePath, metadata, typeInfo) {
    if (!metadata?.photoTakenTime?.timestamp) {
      this.log(`No valid timestamp in metadata for ${path.basename(filePath)}`);
      return false;
    }

    try {
      const currentMetadata = await exiftool.read(filePath);
      const hasExistingDate = this.hasExistingTimestamp(currentMetadata, typeInfo.category);

      if (hasExistingDate) {
        this.log(`Metadata date already exists for ${path.basename(filePath)} (${typeInfo.actualType}), skipping`);
        return false;
      }

      const timestamp = parseInt(metadata.photoTakenTime.timestamp);
      const photoDate = new Date(timestamp * 1000);
      const dateUTC = photoDate.toISOString()
        .replace('T', ' ')
        .replace(/\.\d{3}Z$/, '')
        .replace(/-/g, ':')
        .substring(0, 19);

      const metadataFields = this.getMetadataFields(typeInfo.category, dateUTC, metadata, timestamp);
      await exiftool.write(filePath, metadataFields, ['-overwrite_original']);

      if (typeInfo.actualType === 'PNG' || typeInfo.actualType === 'GIF') {
        await this.updateFileTimestamps(filePath, metadata, typeInfo);
      }

      this.log(`Updated metadata for ${path.basename(filePath)} (${typeInfo.actualType}): ${dateUTC} UTC (${metadata.photoTakenTime.formatted})`);
      this.logToFile(`METADATA UPDATED: ${path.basename(filePath)} (${typeInfo.actualType}) - Date: ${dateUTC} UTC (Original: ${metadata.photoTakenTime.formatted})`);
      this.stats.exifUpdated++;
      return true;
    } catch (error) {
      // Handle various cases where metadata writing fails but we can still update file timestamps
      const errorMessage = error.message || '';
      const shouldFallbackToTimestamps = 
        errorMessage.includes('sidx box') || 
        errorMessage.includes('Can\'t yet handle') ||
        errorMessage.includes('Can\'t currently write RIFF AVI') ||
        errorMessage.includes('RIFF AVI files') ||
        errorMessage.includes('Error reading OtherImageStart data') ||
        errorMessage.includes('ExifIFD') ||
        errorMessage.includes('corrupted') ||
        errorMessage.includes('invalid');

      if (shouldFallbackToTimestamps) {
        this.log(`File ${path.basename(filePath)} has metadata issues (${errorMessage.split(' - ')[0]}), updating file timestamps instead`);
        const success = await this.updateFileTimestamps(filePath, metadata, typeInfo);
        if (success) {
          this.logToFile(`TIMESTAMPS UPDATED: ${path.basename(filePath)} (${typeInfo.actualType}) - File dates updated due to metadata issues (Original: ${metadata.photoTakenTime.formatted})`);
          this.stats.exifUpdated++;
          return true;
        } else {
          this.logToFile(`FAILED: ${path.basename(filePath)} (${typeInfo.actualType}) - Could not update metadata or timestamps`);
          return false;
        }
      }

      this.logError(`Failed to update metadata for ${filePath}`, error);
      return false;
    }
  }

  async updateFileTimestamps(filePath, metadata, typeInfo) {
    try {
      const timestamp = parseInt(metadata.photoTakenTime.timestamp);
      const photoDate = new Date(timestamp * 1000);
      await fs.utimes(filePath, photoDate, photoDate);
      this.log(`Updated file timestamps for ${path.basename(filePath)} (${typeInfo.actualType}): ${photoDate.toISOString()} (${metadata.photoTakenTime.formatted})`);
      return true;
    } catch (error) {
      this.logError(`Failed to update file timestamps for ${filePath}`, error);
      return false;
    }
  }

  hasExistingTimestamp(metadata, category) {
    const hasDateTimeOriginal = metadata.DateTimeOriginal &&
      metadata.DateTimeOriginal !== '0000:00:00 00:00:00' &&
      String(metadata.DateTimeOriginal).indexOf('1970:01:01') === -1;

    const hasCreateDate = metadata.CreateDate &&
      metadata.CreateDate !== '0000:00:00 00:00:00' &&
      String(metadata.CreateDate).indexOf('1970:01:01') === -1;

    switch (category) {
      case 'image':
      case 'raw':
        return hasDateTimeOriginal || hasCreateDate;
      case 'video':
        const hasMediaCreateDate = metadata.MediaCreateDate &&
          metadata.MediaCreateDate !== '0000:00:00 00:00:00' &&
          String(metadata.MediaCreateDate).indexOf('1970:01:01') === -1;
        const hasTrackCreateDate = metadata.TrackCreateDate &&
          metadata.TrackCreateDate !== '0000:00:00 00:00:00' &&
          String(metadata.TrackCreateDate).indexOf('1970:01:01') === -1;
        return hasCreateDate || hasMediaCreateDate || hasTrackCreateDate;
      default:
        return hasCreateDate;
    }
  }

  getMetadataFields(category, dateUTC, googleMetadata, timestamp) {
    const baseFields = {
      CreateDate: dateUTC,
      ModifyDate: dateUTC,
      Comment: `Google Photos: ${googleMetadata.photoTakenTime.formatted} (${timestamp})`
    };

    switch (category) {
      case 'image':
      case 'raw':
        return {
          ...baseFields,
          DateTimeOriginal: dateUTC,
          OffsetTimeOriginal: '+00:00',
          OffsetTime: '+00:00',
          OffsetTimeDigitized: '+00:00',
          GPSTimeStamp: new Date(timestamp * 1000).toISOString().split('T')[1].replace(/\.\d{3}Z$/, ''),
          GPSDateStamp: new Date(timestamp * 1000).toISOString().split('T')[0].replace(/-/g, ':'),
          ImageDescription: `Google Photos: ${googleMetadata.photoTakenTime.formatted}`,
          UserComment: `Original timestamp: ${timestamp} (${googleMetadata.photoTakenTime.formatted})`
        };

      case 'video':
        return {
          ...baseFields,
          MediaCreateDate: dateUTC,
          TrackCreateDate: dateUTC,
          ContentCreateDate: dateUTC,
          Title: `Google Photos: ${googleMetadata.photoTakenTime.formatted}`,
          Description: `Original timestamp: ${timestamp} (${googleMetadata.photoTakenTime.formatted})`
        };

      default:
        return baseFields;
    }
  }

  async processFile(filePath) {
    this.log(`Processing: ${path.basename(filePath)}`);

    const typeInfo = await this.getFileTypeInfo(filePath);
    if (!typeInfo.isSupported) {
      this.log(`Skipping ${path.basename(filePath)}: Unsupported file type (${typeInfo.actualType})`);
      return;
    }

    const metadata = await this.readMetadataJson(filePath);
    const correctedPath = await this.renameToCorrectExtension(filePath, typeInfo);

    if (metadata) {
      const metadataUpdated = await this.updateMetadata(correctedPath, metadata, typeInfo);

      if (!metadataUpdated && (typeInfo.actualType === 'PNG' || typeInfo.actualType === 'GIF')) {
        this.log(`Checking file timestamps for ${path.basename(correctedPath)} (${typeInfo.actualType})`);
        const timestampUpdated = await this.updateFileTimestamps(correctedPath, metadata, typeInfo);
        if (timestampUpdated) {
          this.logToFile(`TIMESTAMPS UPDATED: ${path.basename(correctedPath)} (${typeInfo.actualType}) - File dates corrected (Original: ${metadata.photoTakenTime.formatted})`);
          this.stats.exifUpdated++;
        }
      }
    }

    this.stats.processed++;
  }

  async writeLogFile() {
    if (this.logEntries.length === 0) return;

    const logContent = [
      `Google Takeout Photo Fixer - Processing Log`,
      `Generated: ${new Date().toISOString()}`,
      `=`.repeat(60),
      '',
      ...this.logEntries,
      '',
      `=`.repeat(60),
      `Summary: ${this.stats.processed} processed, ${this.stats.renamed} renamed, ${this.stats.exifUpdated} EXIF updated`
    ].join('\n');

    try {
      await fs.writeFile(this.logFilePath, logContent, 'utf8');
      this.log(`Log file written: ${this.logFilePath}`);
    } catch (error) {
      this.logError('Failed to write log file', error);
    }
  }

  async printSummary() {
    this.log('='.repeat(50));
    this.log('PROCESSING COMPLETE');
    this.log(`Files processed: ${this.stats.processed}`);
    this.log(`Files renamed: ${this.stats.renamed}`);
    this.log(`EXIF dates updated: ${this.stats.exifUpdated}`);

    if (this.errors.length > 0) {
      this.log(`Errors encountered: ${this.errors.length}`);
      this.errors.forEach(error => console.error(`  - ${error}`));
    }
    this.log('='.repeat(50));
  }

  async run(directory = '.', shouldEndExiftool = true) {
    this.log('Starting Google Takeout photo fixer...');
    this.log(`Working directory: ${path.resolve(directory)}`);

    this.logFilePath = path.join(directory, `google-takeout-fixer-${new Date().toISOString().split('T')[0]}.log`);

    const mediaFiles = await this.findMediaFiles(directory);

    if (mediaFiles.length === 0) {
      this.log('No media files found');
      return;
    }

    for (const mediaFile of mediaFiles) {
      await this.processFile(mediaFile);
    }

    await this.printSummary();
    await this.writeLogFile();
    
    if (shouldEndExiftool) {
      await exiftool.end();
    }
  }
}

// Function to validate directory paths
async function validateDirectories(directories) {
  const validPaths = [];
  const invalidPaths = [];

  for (const dir of directories) {
    try {
      const stats = await fs.stat(dir);
      if (stats.isDirectory()) {
        validPaths.push(dir);
      } else {
        invalidPaths.push(`${dir} (not a directory)`);
      }
    } catch (error) {
      invalidPaths.push(`${dir} (${error.code === 'ENOENT' ? 'does not exist' : error.message})`);
    }
  }

  return { validPaths, invalidPaths };
}

// Function to prompt user for confirmation
function promptConfirmation() {
  return new Promise((resolve) => {
    const readline = require('readline');
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });

    rl.question('Do you want to continue? (y/N): ', (answer) => {
      rl.close();
      resolve(answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes');
    });
  });
}

// Main function to handle multiple directories
async function runMultipleDirectories(directories) {
  console.log(`\n=== Google Takeout Photo Fixer - Multiple Directory Mode ===`);
  console.log(`Received ${directories.length} directory path(s):`);
  directories.forEach((dir, index) => {
    console.log(`  ${index + 1}. ${dir}`);
  });

  console.log('\nValidating directories...');
  const { validPaths, invalidPaths } = await validateDirectories(directories);

  console.log(`\nValidation Results:`);
  console.log(`  Valid directories: ${validPaths.length}`);
  console.log(`  Invalid directories: ${invalidPaths.length}`);

  if (validPaths.length > 0) {
    console.log(`\nValid directories:`);
    validPaths.forEach((dir, index) => {
      console.log(`  ${index + 1}. ${dir}`);
    });
  }

  if (invalidPaths.length > 0) {
    console.log(`\nInvalid directories:`);
    invalidPaths.forEach((dir, index) => {
      console.log(`  ${index + 1}. ${dir}`);
    });
  }

  if (validPaths.length === 0) {
    console.log('\nNo valid directories found. Exiting.');
    return;
  }

  console.log(`\nReady to process ${validPaths.length} valid director${validPaths.length === 1 ? 'y' : 'ies'}.`);
  const shouldContinue = await promptConfirmation();

  if (!shouldContinue) {
    console.log('Operation cancelled by user.');
    return;
  }

  console.log('\nStarting processing...\n');

  // Process each valid directory sequentially
  for (let i = 0; i < validPaths.length; i++) {
    const directory = validPaths[i];
    console.log(`\n${'='.repeat(80)}`);
    console.log(`Processing directory ${i + 1}/${validPaths.length}: ${directory}`);
    console.log(`${'='.repeat(80)}`);

    try {
      const fixer = new GoogleTakeoutFixer();
      const isLastDirectory = i === validPaths.length - 1;
      await fixer.run(directory, isLastDirectory);
    } catch (error) {
      console.error(`Error processing directory ${directory}:`, error);
      console.log('Continuing with next directory...\n');
    }

    if (i < validPaths.length - 1) {
      console.log(`\nCompleted directory ${i + 1}/${validPaths.length}. Moving to next directory...\n`);
    }
  }

  // Ensure exiftool is closed if we processed directories but had errors
  try {
    await exiftool.end();
  } catch (error) {
    // exiftool might already be closed, ignore the error
  }

  console.log(`\n${'='.repeat(80)}`);
  console.log(`ALL DIRECTORIES PROCESSED`);
  console.log(`Successfully processed ${validPaths.length} director${validPaths.length === 1 ? 'y' : 'ies'}`);
  console.log(`${'='.repeat(80)}`);
}

// Run the fixer
if (require.main === module) {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    // No arguments provided, use current directory (original behavior)
    const fixer = new GoogleTakeoutFixer();
    fixer.run('.').catch(error => {
      console.error('Fatal error:', error);
      process.exit(1);
    });
  } else if (args.length === 1) {
    // Single directory provided (original behavior)
    const directory = args[0];
    const fixer = new GoogleTakeoutFixer();
    fixer.run(directory).catch(error => {
      console.error('Fatal error:', error);
      process.exit(1);
    });
  } else {
    // Multiple directories provided (new behavior)
    runMultipleDirectories(args).catch(error => {
      console.error('Fatal error:', error);
      process.exit(1);
    });
  }
}

module.exports = GoogleTakeoutFixer;