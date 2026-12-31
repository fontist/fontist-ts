# frozen_string_literal: true

# Regenerates spec/fixtures/corpus-goldens.json.gz from the Ruby tier
# (`fontist/fontist`), the arbiter for the corpus conformance spec.
#
# usage (from a fontist/fontist checkout with its bundle):
#   bundle exec ruby /path/to/fontist-ts/scripts/generate-corpus-goldens.rb \
#     /path/to/formulas/Formulas spec/fixtures/corpus-goldens.json.gz <FORMULAS_REV>
require "fontist"
require "json"
require "pathname"
require "zlib"

root = ARGV[0] or abort "usage: generate-corpus-goldens.rb FORMULAS_DIR OUT [REV]"
out = ARGV[1] or abort "usage: generate-corpus-goldens.rb FORMULAS_DIR OUT [REV]"
rev = ARGV[2] || File.read(File.join(__dir__, "..", "FORMULAS_REV")).strip
Fontist::Native.available?

files = {}
Dir.glob(File.join(root, "**", "*.yml")).sort.each do |path|
  rel = Pathname.new(path).relative_path_from(Pathname.new(root)).to_s
  files[rel] = File.read(path)
end

indexes = Fontist::Native.build_indexes(files, "/formulas/")
warn "indexes: unreadable=#{indexes['unreadable'].size}"

declared = {}
faces = {}
errors = []
files.each do |rel, content|
  key = rel.sub(/\.yml\z/, "")
  begin
    formula = Fontist::Formula.from_yaml(content)
  rescue StandardError => e
    errors << [key, e.class.to_s, e.message.to_s[0, 120]]
    next
  end
  rows = formula.all_fonts.flat_map(&:styles).select(&:weight).map do |s|
    [s.family_name.to_s.downcase, s.type&.to_s&.downcase, s.weight]
  end
  declared[key] = rows.sort_by { |r| [r[0], r[1].to_s, r[2]] } unless rows.empty?
  face_rows = Fontist::Css::Styles.faces(formula).map do |face|
    [face.weight, face.italic, face.style.font]
  end
  faces[key] = face_rows unless face_rows.empty?
end
warn "formulas: errors=#{errors.size} declared=#{declared.size} faces=#{faces.size}"

data = JSON.generate(
  "formulas_rev" => rev,
  "indexes" => indexes,
  "declared_weights" => declared,
  "faces" => faces,
  "errors" => errors,
)
if out.end_with?(".gz")
  File.binwrite(out, Zlib.gzip(data))
else
  File.write(out, data)
end
warn "wrote #{out} #{File.size(out)} bytes"
