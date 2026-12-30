#!/usr/bin/env node

const fs = require('fs').promises;
const path = require('path');
const { glob } = require('glob');

class DateExtractorRenamer {
  constructor() {
    this.stats = {
      processed: 0,
      renamed: 0,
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

    return {
      year,
      month,
      day,
      hour,
      minute,
      second,
      dateString: `${year}-${month}-${day}`,
      timeString: `${hour}:${minute}:${second}`,
      originalPrefix: `${year}${month}${day}_${hour}${minute}${second}_`
    };
  }

  generateNewFilename(originalPath, dateTimeInfo) {
    const directory = path.dirname(originalPath);
    const originalFilename = path.basename(originalPath);
    const extension = path.extname(originalFilename);
    
    // Remove the date/time prefix and any remaining underscore + ID
    const withoutDateTime = originalFilename.replace(dateTimeInfo.originalPrefix, '');
    
    // Remove the ID part (everything before the extension, assuming it's after an underscore)
    const withoutId = withoutDateTime.replace(/^[A-F0-9]+/i, '').replace(/^_+/, '');
    
    // If there's still content after removing ID, use it; otherwise use a generic name
    let baseName = withoutId.replace(extension, '') || 'photo';
    
    // Clean up any remaining underscores at the start
    baseName = baseName.replace(/^_+/, '') || 'photo';
    
    // Create the new filename: YYYY-MM-DD_HH-mm-ss_originalname.ext
    const newFilename = `${dateTimeInfo.dateString}_${dateTimeInfo.hour}-${dateTimeInfo.minute}-${dateTimeInfo.second}_${baseName}${extension}`;
    
    return path.join(directory, newFilename);
  }

  async findAvailableFilename(targetPath) {
    try {
      await fs.access(targetPath);
      // File exists, need to find an alternative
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
      // File doesn't exist, we can use the target path
      return targetPath;
    }
  }

  async renameFile(originalPath, newPath) {
    try {
      await fs.rename(originalPath, newPath);
      return true;
    } catch (error) {
      this.logError(`Failed to rename ${originalPath} to ${newPath}`, error);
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

    // Generate new filename
    const newPath = this.generateNewFilename(filePath, dateTimeInfo);
    const finalPath = await this.findAvailableFilename(newPath);

    // If the final path is the same as original, no need to rename
    if (finalPath === filePath) {
      this.log(`Skipping ${filename}: Would result in same filename`);
      this.stats.skipped++;
      return;
    }

    // Perform the rename
    const success = await this.renameFile(filePath, finalPath);
    
    if (success) {
      const originalFilename = path.basename(filePath);
      const newFilename = path.basename(finalPath);
      
      this.log(`Renamed: ${originalFilename} → ${newFilename}`);
      
      // Log to human-readable file
      this.logToHumanFile(
        `RENAMED: ${originalFilename} → ${newFilename} (Date: ${dateTimeInfo.dateString}, Time: ${dateTimeInfo.timeString})`
      );
      
      // Log to revert file (for potential rollback)
      this.logToRevertFile(`mv "${newFilename}" "${originalFilename}"`);
      
      this.stats.renamed++;
    }

    this.stats.processed++;
  }

  async writeLogFiles(directory) {
    // Write human-readable log
    if (this.humanLogEntries.length > 0) {
      const humanLogContent = [
        `Date Extractor Renamer - Human Readable Log`,
        `Generated: ${new Date().toISOString()}`,
        `Directory: ${path.resolve(directory)}`,
        `=`.repeat(60),
        '',
        ...this.humanLogEntries,
        '',
        `=`.repeat(60),
        `Summary: ${this.stats.processed} processed, ${this.stats.renamed} renamed, ${this.stats.skipped} skipped`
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
        `# Date Extractor Renamer - Revert Script`,
        `# Generated: ${new Date().toISOString()}`,
        `# Directory: ${path.resolve(directory)}`,
        `# Run this script to revert all renames`,
        ``,
        `cd "${path.resolve(directory)}"`,
        ``,
        ...this.revertLogEntries,
        ``,
        `echo "Revert completed. ${this.revertLogEntries.length} files renamed back."`
      ].join('\n');

      try {
        await fs.writeFile(this.revertLogFilePath, revertLogContent, 'utf8');
        // Make the revert script executable
        await fs.chmod(this.revertLogFilePath, 0o755);
        this.log(`Revert script written: ${this.revertLogFilePath}`);
      } catch (error) {
        this.logError('Failed to write revert script', error);
      }
    }
  }

  async printSummary() {
    this.log('='.repeat(50));
    this.log('PROCESSING COMPLETE');
    this.log(`Files processed: ${this.stats.processed}`);
    this.log(`Files renamed: ${this.stats.renamed}`);
    this.log(`Files skipped: ${this.stats.skipped}`);

    if (this.errors.length > 0) {
      this.log(`Errors encountered: ${this.errors.length}`);
      this.errors.forEach(error => console.error(`  - ${error}`));
    }
    this.log('='.repeat(50));
  }

  async run(directory = '.') {
    this.log('Starting Date Extractor Renamer...');
    this.log(`Working directory: ${path.resolve(directory)}`);

    // Set up log file paths
    const timestamp = new Date().toISOString().split('T')[0];
    this.humanLogFilePath = path.join(directory, `date-extractor-${timestamp}.log`);
    this.revertLogFilePath = path.join(directory, `date-extractor-revert-${timestamp}.sh`);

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
  console.log(`\n=== Date Extractor Renamer - Multiple Directory Mode ===`);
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
      const renamer = new DateExtractorRenamer();
      await renamer.run(directory);
    } catch (error) {
      console.error(`Error processing directory ${directory}:`, error);
      console.log('Continuing with next directory...\n');
    }

    if (i < validPaths.length - 1) {
      console.log(`\nCompleted directory ${i + 1}/${validPaths.length}. Moving to next directory...\n`);
    }
  }

  console.log(`\n${'='.repeat(80)}`);
  console.log(`ALL DIRECTORIES PROCESSED`);
  console.log(`Successfully processed ${validPaths.length} director${validPaths.length === 1 ? 'y' : 'ies'}`);
  console.log(`${'='.repeat(80)}`);
}

// Run the renamer
if (require.main === module) {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    // No arguments provided, use current directory
    const renamer = new DateExtractorRenamer();
    renamer.run('.').catch(error => {
      console.error('Fatal error:', error);
      process.exit(1);
    });
  } else if (args.length === 1) {
    // Single directory provided
    const directory = args[0];
    const renamer = new DateExtractorRenamer();
    renamer.run(directory).catch(error => {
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

module.exports = DateExtractorRenamer;