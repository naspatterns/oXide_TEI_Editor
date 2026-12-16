<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron">
  <pattern>
    <rule context="(front|back)/note">
      <assert test="@type">A note in front or back matter needs @type.</assert>
    </rule>
  </pattern>
</schema>
