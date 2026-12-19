# SPDX-License-Identifier: GPL-3.0-or-later
PLUGIN_ID := io.github.williamrjribeiro.boottime
VERSION := $(shell sed -n 's/.*"Version": *"\([^"]*\)".*/\1/p' package/metadata.json)

.PHONY: all test pot translations install uninstall run package clean screenshots site-preview

all: test translations

test:
	node --test tests/

# Extract translatable strings and merge them into every .po file.
pot:
	./package/translate/merge.sh

# Compile .po files into the .mo files Plasma loads.
translations:
	./package/translate/build.sh

install: translations
	kpackagetool6 -t Plasma/Applet -u package 2>/dev/null || kpackagetool6 -t Plasma/Applet -i package

uninstall:
	kpackagetool6 -t Plasma/Applet -r $(PLUGIN_ID)

# Opens the installed widget in its own window for a quick look.
run: install
	plasmawindowed $(PLUGIN_ID)

# Builds the file to upload to the KDE Store.
package: test translations
	rm -f boot-time-$(VERSION).plasmoid
	cd package && zip -qr ../boot-time-$(VERSION).plasmoid . -x 'translate/*.sh'
	@echo "Built boot-time-$(VERSION).plasmoid"

# Renders the widget with sample data into site/screenshots/ (see tools/screenshots/README.md).
screenshots:
	bun tools/screenshots/shoot.ts

# Full-page screenshots of the website, written to a temp directory.
site-preview:
	bun tools/screenshots/page.ts

clean:
	rm -rf package/contents/locale *.plasmoid
