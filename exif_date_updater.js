#!/usr/bin/env node

const fs = require('fs').promises;
const path = require('path');
const { glob } = require('glob');
const { exiftool } = require('exiftool-vendored');

class ExifDateUpdater {
  constructor() {
    this.stats = {
      processed: 0,
      updated: 0,
      skipped: 0
    };
    this.errors = [];
    this.humanLogEntries = [];
    this.revertLogEntries = [];
    this.humanLogFilePath = null;
    this.revertLogFilePath = null;
  }

  log(message) {
    console.log(`[${new Date().toISOString()}] ${message}`);
  }

  logToHumanFile(entry) {
    this.humanLogEntries.push(entry);
  }

  logToRevertFile(entry) {
    this.revertLogEntries.push(entry);
  }

  logError(message, error = null) {
    const errorMsg = error ? `${message}: ${error.message}` : message;
    console.error(`[ERROR] ${errorMsg}`);
    this.errors.push(errorMsg);
  }

  async findMediaFiles(directory = '.') {
    try {
      // Support all media types from the previous script
      const extensions = ['ARW', 'arw', 'JPG', 'jpg', 'JPEG', 'jpeg', 'PNG', 'png', 'GIF', 'gif',
        'MP4', 'mp4', 'MOV', 'mov', 'AVI', 'avi', 'MKV', 'mkv', 'WEBM', 'webm',
        'HEIC', 'heic', 'TIFF', 'tiff', 'TIF', 'tif', 'CR2', 'cr2', 'NEF', 'nef', 'DNG', 'dng'];
      
      const pattern = path.join(directory, `**/*.{${extensions.join(',')}}`);
      const files = await glob(pattern, { nodir: true });
      this.log(`Found ${files.length} media files`);
      return files;
    } catch (error) {
      this.logError('Error finding media files', error);
      return [];
    }
  }

  extractDateTimeFromFilename(filename) {
    // Pattern: YYYYMMDD_HHmmss_* (e.g., 20210901_114646_E8C9B077.heic)
    const dateTimePattern = /^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})_/;
    const match = filename.match(dateTimePattern);
    
    if (!match) {
      return null;
    }

    const [, year, month, day, hour, minute, second] = match;
    
    // Validate the extracted date/time values
    const yearNum = parseInt(year);
    const monthNum = parseInt(month);
    const dayNum = parseInt(day);
    const hourNum = parseInt(hour);
    const minuteNum = parseInt(minute);
    const secondNum = parseInt(second);

    // Basic validation
    if (yearNum < 1900 || yearNum > 2100 ||
        monthNum < 1 || monthNum > 12 ||
        dayNum < 1 || dayNum > 31 ||
        hourNum > 23 || minuteNum > 59 || secondNum > 59) {
      return null;
    }

    // Create Date object
    const dateObj = new Date(yearNum, monthNum - 1, dayNum, hourNum, minuteNum, secondNum);
    
    return {
      year,
      month,
      day,
      hour,
      minute,
      second,
      dateObj,
      dateString: `${year}-${month}-${day}`,
      timeString: `${hour}:${minute}:${second}`,
      exifDateString: `${year}:${month}:${day} ${hour}:${minute}:${second}`,
      originalPrefix: `${year}${month}${day}_${hour}${minute}${second}_`
    };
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
          isSupported: true
        };
      }

      return { isSupported: false, actualType, currentExtension: extension };
    } catch (error) {
      this.logError(`Cannot determine file type for ${filePath}`, error);
      return { isSupported: false, actualType: 'Unknown', currentExtension: extension };
    }
  }

  async hasExistingTimestamp(filePath, category) {
    try {
      const metadata = await exiftool.read(filePath);
      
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
    } catch (error) {
      this.logError(`Cannot read existing metadata for ${filePath}`, error);
      return false;
    }
  }

  getMetadataFields(category, exifDateString, dateObj) {
    const baseFields = {
      CreateDate: exifDateString,
      ModifyDate: exifDateString,
      Comment: `Date extracted from filename: ${exifDateString}`
    };

    switch (category) {
      case 'image':
      case 'raw':
        return {
          ...baseFields,
          DateTimeOriginal: exifDateString,
          OffsetTimeOriginal: '+00:00',
          OffsetTime: '+00:00',
          OffsetTimeDigitized: '+00:00',
          GPSTimeStamp: dateObj.toISOString().split('T')[1].replace(/\.\d{3}Z$/, ''),
          GPSDateStamp: dateObj.toISOString().split('T')[0].replace(/-/g, ':'),
          ImageDescription: `Date extracted from filename: ${exifDateString}`,
          UserComment: `Original filename date: ${exifDateString}`
        };

      case 'video':
        return {
          ...baseFields,
          MediaCreateDate: exifDateString,
          TrackCreateDate: exifDateString,
          ContentCreateDate: exifDateString,
          Title: `Date extracted from filename: ${exifDateString}`,
          Description: `Original filename date: ${exifDateString}`
        };

      default:
        return baseFields;
    }
  }

  async updateExifData(filePath, dateTimeInfo, typeInfo) {
    try {
      const metadataFields = this.getMetadataFields(typeInfo.category, dateTimeInfo.exifDateString, dateTimeInfo.dateObj);
      await exiftool.write(filePath, metadataFields, ['-overwrite_original']);
      
      this.log(`Updated EXIF data for ${path.basename(filePath)} (${typeInfo.actualType}): ${dateTimeInfo.exifDateString}`);
      this.logToHumanFile(`EXIF UPDATED: ${path.basename(filePath)} (${typeInfo.actualType}) - Date: ${dateTimeInfo.exifDateString}`);
      
      return true;
    } catch (error) {
      // Handle cases where metadata writing fails but we can still update file timestamps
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
        this.log(`File ${path.basename(filePath)} has metadata issues, updating file timestamps instead`);
        const success = await this.updateFileTimestamps(filePath, dateTimeInfo, typeInfo);
        if (success) {
          this.logToHumanFile(`TIMESTAMPS UPDATED: ${path.basename(filePath)} (${typeInfo.actualType}) - Date: ${dateTimeInfo.exifDateString} (fallback)`);
          return true;
        }
      }

      this.logError(`Failed to update EXIF data for ${filePath}`, error);
      return false;
    }
  }

  async updateFileTimestamps(filePath, dateTimeInfo, typeInfo) {
    try {
      await fs.utimes(filePath, dateTimeInfo.dateObj, dateTimeInfo.dateObj);
      this.log(`Updated file timestamps for ${path.basename(filePath)} (${typeInfo.actualType}): ${dateTimeInfo.dateObj.toISOString()}`);
      return true;
    } catch (error) {
      this.logError(`Failed to update file timestamps for ${filePath}`, error);
      return false;
    }
  }

  async processFile(filePath) {
    const filename = path.basename(filePath);
    this.log(`Processing: ${filename}`);

    // Extract date/time from filename
    const dateTimeInfo = this.extractDateTimeFromFilename(filename);
    
    if (!dateTimeInfo) {
      this.log(`Skipping ${filename}: Does not match YYYYMMDD_HHmmss_ pattern`);
      this.stats.skipped++;
      return;
    }

    // Get file type information
    const typeInfo = await this.getFileTypeInfo(filePath);
    if (!typeInfo.isSupported) {
      this.log(`Skipping ${filename}: Unsupported file type (${typeInfo.actualType})`);
      this.stats.skipped++;
      return;
    }

    // Check if file already has timestamp metadata
    const hasExisting = await this.hasExistingTimestamp(filePath, typeInfo.category);
    if (hasExisting) {
      this.log(`Skipping ${filename}: Already has timestamp metadata`);
      this.stats.skipped++;
      return;
    }

    // Update EXIF data
    const success = await this.updateExifData(filePath, dateTimeInfo, typeInfo);
    
    if (success) {
      this.stats.updated++;
      
      // For revert log, we would need to store original metadata, but since we're only
      // updating files without existing timestamps, we can note this in the revert log
      this.logToRevertFile(`# ${filename} - EXIF data was updated from filename date ${dateTimeInfo.exifDateString}`);
      this.logToRevertFile(`# To revert, you would need to remove the added EXIF data manually`);
    }

    this.stats.processed++;
  }

  async writeLogFiles(directory) {
    // Write human-readable log
    if (this.humanLogEntries.length > 0) {
      const humanLogContent = [
        `EXIF Date Updater - Human Readable Log`,
        `Generated: ${new Date().toISOString()}`,
        `Directory: ${path.resolve(directory)}`,
        `=`.repeat(60),
        '',
        ...this.humanLogEntries,
        '',
        `=`.repeat(60),
        `Summary: ${this.stats.processed} processed, ${this.stats.updated} updated, ${this.stats.skipped} skipped`
      ].join('\n');

      try {
        await fs.writeFile(this.humanLogFilePath, humanLogContent, 'utf8');
        this.log(`Human log file written: ${this.humanLogFilePath}`);
      } catch (error) {
        this.logError('Failed to write human log file', error);
      }
    }

    // Write revert log
    if (this.revertLogEntries.length > 0) {
      const revertLogContent = [
        `#!/bin/bash`,
        `# EXIF Date Updater - Revert Information`,
        `# Generated: ${new Date().toISOString()}`,
        `# Directory: ${path.resolve(directory)}`,
        `# Note: This script contains information about what was changed.`,
        `# Actual revert would require removing EXIF data, which is complex.`,
        `# Consider restoring from backup if full revert is needed.`,
        ``,
        ...this.revertLogEntries,
        ``,
        `echo "Revert information logged. ${this.stats.updated} files had EXIF data updated."`
      ].join('\n');

      try {
        await fs.writeFile(this.revertLogFilePath, revertLogContent, 'utf8');
        await fs.chmod(this.revertLogFilePath, 0o755);
        this.log(`Revert information written: ${this.revertLogFilePath}`);
      } catch (error) {
        this.logError('Failed to write revert information', error);
      }
    }
  }

  async printSummary() {
    this.log('='.repeat(50));
    this.log('PROCESSING COMPLETE');
    this.log(`Files processed: ${this.stats.processed}`);
    this.log(`EXIF data updated: ${this.stats.updated}`);
    this.log(`Files skipped: ${this.stats.skipped}`);

    if (this.errors.length > 0) {
      this.log(`Errors encountered: ${this.errors.length}`);
      this.errors.forEach(error => console.error(`  - ${error}`));
    }
    this.log('='.repeat(50));
  }

  async run(directory = '.', shouldEndExiftool = true) {
    this.log('Starting EXIF Date Updater...');
    this.log(`Working directory: ${path.resolve(directory)}`);

    // Set up log file paths
    const timestamp = new Date().toISOString().split('T')[0];
    this.humanLogFilePath = path.join(directory, `exif-date-updater-${timestamp}.log`);
    this.revertLogFilePath = path.join(directory, `exif-date-updater-revert-${timestamp}.sh`);

    const mediaFiles = await this.findMediaFiles(directory);

    if (mediaFiles.length === 0) {
      this.log('No media files found');
      return;
    }

    // Filter files that match the date pattern
    const matchingFiles = mediaFiles.filter(file => {
      const filename = path.basename(file);
      return this.extractDateTimeFromFilename(filename) !== null;
    });

    this.log(`Found ${matchingFiles.length} files matching YYYYMMDD_HHmmss_ pattern out of ${mediaFiles.length} total media files`);

    if (matchingFiles.length === 0) {
      this.log('No files match the required date/time pattern');
      return;
    }

    for (const mediaFile of matchingFiles) {
      await this.processFile(mediaFile);
    }

    await this.printSummary();
    await this.writeLogFiles(directory);
    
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
  console.log(`\n=== EXIF Date Updater - Multiple Directory Mode ===`);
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
      const updater = new ExifDateUpdater();
      const isLastDirectory = i === validPaths.length - 1;
      await updater.run(directory, isLastDirectory);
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

// Run the updater
if (require.main === module) {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    // No arguments provided, use current directory
    const updater = new ExifDateUpdater();
    updater.run('.').catch(error => {
      console.error('Fatal error:', error);
      process.exit(1);
    });
  } else if (args.length === 1) {
    // Single directory provided
    const directory = args[0];
    const updater = new ExifDateUpdater();
    updater.run(directory).catch(error => {
      console.error('Fatal error:', error);
      process.exit(1);
    });
  } else {
    // Multiple directories provided
    runMultipleDirectories(args).catch(error => {
      console.error('Fatal error:', error);
      process.exit(1);
    });
  }
}

module.exports = ExifDateUpdater;